'use client'
import {
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type ReactNode
} from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import toast from 'react-hot-toast'
import { useSessionStore } from '@/entities/session'
import type {
	TaskNotification,
	TaskNotificationPage
} from '@/entities/crm-task-notifications'
import {
	listChatNotifications,
	readChatConversation
} from '@/entities/workspace-collaboration'
import {
	useCollaboration,
	useCollaborationCommand
} from '@/features/workspace-collaboration/model/use-collaboration'
import { CommandNotice } from '@/features/workspace-collaboration/ui/CommandNotice'
import { AppIcon, Button, Drawer, useTooltip } from '@/shared/ui'
import { invalidContractError } from '@/shared/api/authenticated-http-client'
import {
	listCrmNotifications,
	readAllCrmNotifications,
	readCrmNotification,
	type CrmNotification,
	type NotificationSource
} from '../api/crm-notifications.api'
import {
	useMailContext,
	isMailAccessDenied
} from '@/features/manage-mail/model/use-mail-context'
import type { ReminderContext } from '../model/use-reminder-session'
import styles from './TaskNotificationCenter.module.scss'

export type NavigationUnreadCounts = Record<
	'/tasks' | '/inbox' | '/mail' | '/messages',
	number | null
>
export interface NavigationNotificationSnapshot {
	workspaceId: string
	subject: string
	membershipId: string
	sessionRevision: number
	scope: string
	counts: NavigationUnreadCounts
}
export type NotificationSnapshotListener = (
	snapshot: NavigationNotificationSnapshot
) => void
const unknownNavigationCounts: NavigationUnreadCounts = {
	'/tasks': null,
	'/inbox': null,
	'/mail': null,
	'/messages': null
}

type Source = NotificationSource | 'chat'
type BulkSource = Source | 'tasks'
export type NotificationTab = 'all' | 'tasks' | Source
const sourceLabels = {
	intake: 'Заявки',
	mail: 'Почта',
	support: 'Поддержка',
	chat: 'Мессенджер',
	tasks: 'Задачи'
}
const eventLabels = {
	intake: 'Новая заявка',
	mail: 'Входящее письмо',
	support: 'Ответ поддержки',
	chat: 'Сообщение коллеги'
}
const notificationHref = (
	source: Source,
	item: CrmNotification,
	workspaceId: string
) => {
	const base = '?workspaceId=' + encodeURIComponent(workspaceId)
	if (source === 'intake')
		return '/inbox' + base + '&entry=' + item.targetId
	if (source === 'mail')
		return (
			'/mail' +
			base +
			'&mailboxId=' +
			item.mailboxId +
			'&messageId=' +
			item.targetId
		)
	if (source === 'chat')
		return '/messages' + base + '&conversationId=' + item.targetId
	return '/planner' + base + '&supportConversation=' + item.targetId
}

type NotificationHead = {
	items: readonly (Pick<CrmNotification, 'id' | 'createdAt' | 'readAt'> &
		Partial<Pick<TaskNotification, 'kind' | 'dueAt'>>)[]
}
type HeadMarker = { at: number; ids: Set<string> }
type HeadObservation = {
	intake: NotificationHead | null
	support: NotificationHead | null
	mail: NotificationHead | null
	chat: NotificationHead | null
	tasks: NotificationHead | null
	open: boolean
	markers: Partial<Record<Source | 'tasks', HeadMarker>>
	notice: number
}

// DUE records are created ahead of time and become visible at their deadline.
const eventTime = (item: NotificationHead['items'][number]) =>
	Date.parse(
		item.kind === 'DUE' && item.dueAt ? item.dueAt : item.createdAt
	)

export function inspectNotificationHead(
	head: NotificationHead,
	previous?: HeadMarker
) {
	const at = Math.max(previous?.at ?? 0, ...head.items.map(eventTime))
	const ids = new Set(previous?.at === at ? previous.ids : [])
	const newEvent =
		!!previous &&
		head.items.some(
			item =>
				item.readAt === null &&
				(eventTime(item) > previous.at ||
					(eventTime(item) === previous.at && !previous.ids.has(item.id)))
		)
	for (const item of head.items)
		if (eventTime(item) === at) ids.add(item.id)
	return { marker: { at, ids: new Set([...ids].slice(-100)) }, newEvent }
}

export function CombinedNotificationCenter({
	context,
	open,
	setOpen,
	taskCount,
	taskSnapshot,
	taskContent,
	onTaskRead,
	tab,
	setTab,
	onSnapshot
}: {
	context: ReminderContext
	open: boolean
	setOpen: (open: boolean) => void
	taskCount: number | null
	taskSnapshot: TaskNotificationPage | null
	taskContent: ReactNode
	onTaskRead: (item: TaskNotification) => Promise<void>
	tab: NotificationTab
	setTab: (tab: NotificationTab) => void
	onSnapshot?: NotificationSnapshotListener
}) {
	const [page, setPage] = useState(1)
	const [unread, setUnread] = useState(false)
	const [busy, setBusy] = useState(false)
	const bulkInFlight = useRef(false)
	const [bulkFailures, setBulkFailures] = useState<BulkSource[]>([])
	const [observed, setObserved] = useState<HeadObservation | null>(null)
	const client = useQueryClient()
	const live = useRef(true)
	useLayoutEffect(() => {
		live.current = true
		return () => {
			live.current = false
		}
	}, [])
	const mailContext = useMailContext()
	const collaboration = useCollaboration()
	const chatRead = useCollaborationCommand(
		collaboration,
		'chat:notification-read',
		readChatConversation,
		() => undefined,
		false
	)
	const session = context.session
	const current = () =>
		live.current &&
		!!session &&
		useSessionStore.getState().session?.accessToken ===
			session.accessToken &&
		useSessionStore.getState().session?.userId === session.userId &&
		useSessionStore.getState().sessionRevision === context.sessionRevision
	const canIntake =
		!!session &&
		context.permissions.isSuccess &&
		context.authority?.subject === session.userId &&
		context.authority?.permissions.includes('intake:read')
	const deniedIntake = context.permissions.isSuccess && !canIntake
	const sameMailContext =
		context.workspace.workspaceId === mailContext.workspace.workspaceId &&
		context.workspace.membership.membershipId ===
			mailContext.workspace.membership.membershipId &&
		context.sessionRevision === mailContext.sessionRevision &&
		session?.accessToken === mailContext.session?.accessToken &&
		session?.userId === mailContext.session?.userId
	const canMail =
		!!session &&
		sameMailContext &&
		!mailContext.capabilities.isError &&
		mailContext.capabilities.data?.enabled === true &&
		mailContext.capabilities.data.mailPermissions.includes('mail:read')
	const load = async (
		source: Source,
		requestedPage: number,
		requestedUnread: boolean
	) => {
		if (
			!current() ||
			(source === 'mail' &&
				(!sameMailContext || !mailContext.current())) ||
			(source === 'chat' && !collaboration.current())
		)
			throw invalidContractError()
		const result =
			source === 'chat'
				? await listChatNotifications(session!.accessToken, {
						workspaceId: context.workspace.workspaceId,
						subject: session!.userId,
						page: requestedPage,
						pageSize: 10,
						unreadOnly: requestedUnread
					}).then(value => ({
						...value,
						items: value.items.map(item => ({
							id: item.id,
							title: item.title + ': ' + item.text.slice(0, 160),
							createdAt: item.createdAt,
							readAt: item.readAt,
							targetId: item.conversationId,
							sequence: item.sequence
						}))
					}))
				: await listCrmNotifications(
						source,
						session!.accessToken,
						context.workspace.workspaceId,
						requestedPage,
						requestedUnread
					)
		if (
			!current() ||
			(source === 'mail' &&
				(!sameMailContext || !mailContext.current())) ||
			(source === 'chat' && !collaboration.current())
		)
			throw invalidContractError()
		return result
	}
	const intake = useQuery({
		queryKey: [
			'crm-intake-notifications',
			context.key,
			tab === 'intake' ? page : 1,
			tab === 'intake' && unread
		],
		queryFn: () =>
			load(
				'intake',
				tab === 'intake' ? page : 1,
				tab === 'intake' && unread
			),
		enabled: !!canIntake,
		retry: false,
		gcTime: 0,
		refetchInterval: 60000
	})
	const support = useQuery({
		queryKey: [
			'crm-support-notifications',
			context.key,
			tab === 'support' ? page : 1,
			tab === 'support' && unread
		],
		queryFn: () =>
			load(
				'support',
				tab === 'support' ? page : 1,
				tab === 'support' && unread
			),
		enabled: !!session,
		retry: false,
		gcTime: 0,
		refetchInterval: 60000
	})
	// These observers share the default list requests. They remain on the
	// newest page when the drawer changes its filter or browses older records.
	const intakeHead = useQuery({
		queryKey: ['crm-intake-notifications', context.key, 1, false],
		queryFn: () => load('intake', 1, false),
		enabled: !!canIntake,
		retry: false,
		gcTime: 0,
		refetchInterval: 60000
	})
	const supportHead = useQuery({
		queryKey: ['crm-support-notifications', context.key, 1, false],
		queryFn: () => load('support', 1, false),
		enabled: !!session,
		retry: false,
		gcTime: 0,
		refetchInterval: 60000
	})
	const mail = useQuery({
		queryKey: [
			'crm-mail-notifications',
			context.key,
			...mailContext.key,
			tab === 'mail' ? page : 1,
			tab === 'mail' && unread
		],
		queryFn: () =>
			load('mail', tab === 'mail' ? page : 1, tab === 'mail' && unread),
		enabled: !!canMail,
		retry: false,
		gcTime: 0,
		refetchInterval: query =>
			!query.state.error && canMail ? 15000 : false
	})
	const mailHead = useQuery({
		queryKey: [
			'crm-mail-notifications',
			context.key,
			...mailContext.key,
			1,
			false
		],
		queryFn: () => load('mail', 1, false),
		enabled: !!canMail,
		retry: false,
		gcTime: 0,
		refetchInterval: query =>
			!query.state.error && canMail ? 15000 : false
	})
	const deniedMail =
		isMailAccessDenied(mailContext.capabilities.error) ||
		(mailContext.capabilities.isSuccess && !canMail) ||
		isMailAccessDenied(mail.error) ||
		isMailAccessDenied(mailHead.error)
	const chat = useQuery({
		queryKey: [
			'crm-chat-notifications',
			context.key,
			context.workspace.membership.membershipId,
			tab === 'chat' ? page : 1,
			tab === 'chat' && unread
		],
		queryFn: () =>
			load('chat', tab === 'chat' ? page : 1, tab === 'chat' && unread),
		enabled: collaboration.ready,
		retry: false,
		gcTime: 0,
		refetchInterval: 30000
	})
	const chatHead = useQuery({
		queryKey: [
			'crm-chat-notifications',
			context.key,
			context.workspace.membership.membershipId,
			1,
			false
		],
		queryFn: () => load('chat', 1, false),
		enabled: collaboration.ready,
		retry: false,
		gcTime: 0,
		refetchInterval: 30000
	})
	const latestChat =
		collaboration.ready && chatHead.isSuccess && !chat.isError
			? chatHead.data
			: null
	const latestMail =
		canMail && !deniedMail && !mail.isError && mailHead.isSuccess
			? mailHead.data
			: null
	const latestIntake =
		canIntake && intakeHead.isSuccess ? intakeHead.data : null
	const latestSupport =
		session && supportHead.isSuccess ? supportHead.data : null
	if (
		!observed ||
		observed.intake !== latestIntake ||
		observed.support !== latestSupport ||
		observed.mail !== latestMail ||
		observed.chat !== latestChat ||
		observed.tasks !== taskSnapshot ||
		observed.open !== open
	) {
		let newEvent = false
		const markers = { ...observed?.markers }
		for (const [source, head] of [
			['intake', latestIntake],
			['support', latestSupport],
			['mail', latestMail],
			['chat', latestChat],
			['tasks', taskSnapshot]
		] as const) {
			if (!head) continue
			const result = inspectNotificationHead(head, markers[source])
			markers[source] = result.marker
			newEvent ||= result.newEvent
		}
		setObserved({
			intake: latestIntake,
			support: latestSupport,
			mail: latestMail,
			chat: latestChat,
			tasks: taskSnapshot,
			open,
			markers,
			notice: open ? 0 : (observed?.notice ?? 0) + Number(newEvent)
		})
	}
	const notice = observed?.notice ?? 0
	useEffect(() => {
		if (!notice) return
		const timer = setTimeout(
			() => setObserved(value => value && { ...value, notice: 0 }),
			4000
		)
		return () => clearTimeout(timer)
	}, [notice])
	// Publish the already observed counters. Navigation never owns another query
	// or poller, and an old workspace/session/scope snapshot cannot be reused.
	const workspaceId = context.workspace.workspaceId
	const subject = session?.userId ?? ''
	const membershipId = context.workspace.membership.membershipId
	const sessionRevision = context.sessionRevision
	const scope = context.scopeKey
	const verified =
		context.permissions.isSuccess &&
		!context.permissions.isFetching &&
		context.authority?.workspaceId === workspaceId &&
		context.authority.subject === subject
	const intakeCount = deniedIntake
		? 0
		: (latestIntake?.unreadCount ?? null)
	const mailCount = mailContext.capabilities.isFetching
		? null
		: deniedMail
			? 0
			: (latestMail?.unreadCount ?? null)
	const chatCount = latestChat?.unreadCount ?? null
	useEffect(() => {
		const binding = {
			workspaceId,
			subject,
			membershipId,
			sessionRevision,
			scope
		}
		onSnapshot?.({
			...binding,
			counts: verified
				? {
						'/tasks': taskCount,
						'/inbox': intakeCount,
						'/mail': mailCount,
						'/messages': chatCount
					}
				: unknownNavigationCounts
		})
		return () =>
			onSnapshot?.({ ...binding, counts: unknownNavigationCounts })
	}, [
		onSnapshot,
		workspaceId,
		subject,
		membershipId,
		sessionRevision,
		scope,
		verified,
		taskCount,
		intakeCount,
		mailCount,
		chatCount
	])
	const counts = [
		taskCount,
		deniedIntake ? 0 : (latestIntake?.unreadCount ?? null),
		latestSupport?.unreadCount ?? null,
		deniedMail ? 0 : (latestMail?.unreadCount ?? null),
		latestChat?.unreadCount ?? null
	]
	const count = counts.reduce<number>((sum, n) => sum + (n ?? 0), 0)
	const partial = counts.some(n => n === null)
	const hint = useTooltip<HTMLButtonElement>(
		'Новые заявки, сообщения коллег, почта, ответы поддержки и ваши задачи.',
		!open
	)
	const query =
		tab === 'intake'
			? intake
			: tab === 'mail'
				? mail
				: tab === 'chat'
					? chat
					: support
	const refresh = async () => {
		if (!current()) return
		if (tab === 'all') {
			await Promise.all([
				canIntake ? intakeHead.refetch() : undefined,
				supportHead.refetch(),
				canMail ? mailHead.refetch() : undefined,
				collaboration.ready ? chatHead.refetch() : undefined,
				client.invalidateQueries({ queryKey: ['crm-task-notifications'] })
			])
			return
		}
		if (tab === 'chat') {
			await Promise.all([chat.refetch(), chatHead.refetch()])
			return
		}
		if (tab === 'mail') {
			const fresh = await mailContext.capabilities.refetch()
			if (
				!current() ||
				!mailContext.current() ||
				fresh.isError ||
				!fresh.data?.enabled ||
				!fresh.data.mailPermissions.includes('mail:read')
			)
				return
			await Promise.all([mail.refetch(), mailHead.refetch()])
		} else if (tab === 'intake')
			await Promise.all([intake.refetch(), intakeHead.refetch()])
		else await Promise.all([support.refetch(), supportHead.refetch()])
	}
	const mark = async (source: Source, item: CrmNotification) => {
		if (
			!current() ||
			busy ||
			(source === 'mail' && (!canMail || !mailContext.current()))
		)
			return
		if (source === 'chat') {
			if (item.readAt !== null || !item.sequence || chatRead.locked) return
			await chatRead.execute(() => ({
				...collaboration.binding,
				conversationId: item.targetId,
				commandId: crypto.randomUUID(),
				throughSequence: item.sequence!
			}))
			return
		}
		setBusy(true)
		try {
			await readCrmNotification(
				source,
				session!.accessToken,
				context.workspace.workspaceId,
				item
			)
			if (current() && (source !== 'mail' || mailContext.current()))
				toast.success(
					item.readAt === null
						? 'Отмечено прочитанным'
						: 'Отмечено непрочитанным'
				)
		} catch {
			if (source === 'mail' && current() && mailContext.current())
				await client.resetQueries({
					queryKey: [
						'crm-mail-notifications',
						context.key,
						...mailContext.key
					]
				})
			if (current() && (source !== 'mail' || mailContext.current()))
				toast.error(
					'Не удалось подтвердить отметку. Обновляем уведомления.'
				)
		} finally {
			if (current() && (source !== 'mail' || mailContext.current())) {
				await client.invalidateQueries({
					queryKey: [
						source === 'intake'
							? 'crm-intake-notifications'
							: source === 'mail'
								? 'crm-mail-notifications'
								: 'crm-support-notifications'
					]
				})
				if (source === 'support')
					await client.invalidateQueries({ queryKey: ['support-chat'] })
				setBusy(false)
			}
		}
	}
	const markAll = async () => {
		if (
			!session ||
			!current() ||
			!verified ||
			busy ||
			bulkInFlight.current ||
			chatRead.locked
		)
			return
		bulkInFlight.current = true
		setBusy(true)
		setBulkFailures([])
		const throughAt = new Date().toISOString()
		const sources = [
			{
				source: 'tasks',
				denied: taskCount === 0 && !context.canRead,
				ready: context.actorConfirmed && context.current(),
				keys: [['crm-task-notifications', context.key]]
			},
			{
				source: 'intake',
				denied: deniedIntake,
				ready: canIntake,
				keys: [['crm-intake-notifications', context.key]]
			},
			{
				source: 'mail',
				denied: deniedMail,
				ready: canMail && mailContext.current(),
				keys: [['crm-mail-notifications', context.key, ...mailContext.key]]
			},
			{
				source: 'chat',
				denied: false,
				ready:
					collaboration.binding.workspaceId === workspaceId &&
					collaboration.binding.subject === subject &&
					collaboration.current(),
				keys: [
					['crm-chat-notifications', context.key],
					['workspace-chat-conversations', workspaceId],
					['workspace-chat-messages', workspaceId]
				]
			},
			{
				source: 'support',
				denied: false,
				ready: true,
				keys: [
					['crm-support-notifications', context.key],
					['support-chat', `${subject}:${sessionRevision}`]
				]
			}
		] as const
		try {
			const results = await Promise.all(
				sources.map(async ({ source, denied, ready, keys }) => {
					if (denied) return null
					if (!ready) return source
					try {
						await readAllCrmNotifications(
							source,
							session.accessToken,
							workspaceId,
							throughAt,
							context.actor?.membershipId ?? null
						)
						return null
					} catch {
						return source
					} finally {
						if (current())
							await Promise.all(
								keys.map(queryKey =>
									client.invalidateQueries({ queryKey })
								)
							)
					}
				})
			)
			if (!current()) return
			const failures = results.filter(source => source !== null)
			setPage(1)
			setBulkFailures(failures)
			if (!failures.length)
				toast.success('Уведомления отмечены прочитанными')
		} finally {
			bulkInFlight.current = false
			if (current()) setBusy(false)
		}
	}
	const recent = [
		...(
			[
				['intake', latestIntake],
				['support', latestSupport],
				['mail', latestMail],
				['chat', latestChat]
			] as const
		).flatMap(([source, head]) =>
			(head?.items ?? []).map(item => ({
				id: source + ':' + item.id,
				source: source as Source | 'tasks',
				title: item.title,
				at: item.createdAt,
				readAt: item.readAt,
				href: notificationHref(
					source,
					item,
					context.workspace.workspaceId
				),
				mark: () => mark(source, item),
				canMark:
					item.readAt === null ||
					(source !== 'support' && source !== 'chat')
			}))
		),
		...(taskSnapshot?.items ?? []).map(item => ({
			id: 'tasks:' + item.id,
			source: 'tasks' as const,
			title: item.title,
			at: item.kind === 'DUE' ? item.dueAt : item.createdAt,
			readAt: item.readAt,
			href: item.href,
			mark: () => onTaskRead(item),
			canMark: true
		}))
	].sort(
		(a, b) =>
			Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id)
	)
	return (
		<>
			<div className={styles.triggerGroup}>
				<button
					{...hint.triggerProps}
					type="button"
					className={`${styles.trigger} ${count > 0 ? styles.hasUnread : ''}`}
					aria-label={
						partial
							? 'Уведомления, часть счётчиков недоступна'
							: 'Уведомления, непрочитанных: ' + count
					}
					aria-haspopup="dialog"
					aria-expanded={open}
					title="Уведомления"
					onClick={() => {
						hint.close()
						setOpen(true)
					}}
				>
					<AppIcon name="bell" size={20} />
					{count > 0 || partial ? (
						<span className={styles.badge} aria-hidden="true">
							{count > 99 ? '99+' : count || '…'}
						</span>
					) : null}
				</button>
				{notice > 0 && !open ? (
					<span
						className={styles.eventNotice}
						role="status"
						aria-live="polite"
					>
						Новое событие
					</span>
				) : null}
			</div>
			{hint.tooltip}
			<Drawer
				isOpen={open}
				onClose={() => setOpen(false)}
				title="Уведомления"
				description="Заявки, сообщения коллег, входящая почта, поддержка и задачи."
				size="md"
			>
				<div className={styles.content}>
					<div
						className={styles.tabs}
						role="group"
						aria-label="Виды уведомлений"
					>
						<Button
							variant={tab === 'all' ? 'primary' : 'secondary'}
							aria-pressed={tab === 'all'}
							onClick={() => {
								setTab('all')
								setPage(1)
							}}
						>
							Все
						</Button>
						{(['intake', 'chat', 'mail', 'support', 'tasks'] as const).map(
							source => (
								<Button
									key={source}
									variant={tab === source ? 'primary' : 'secondary'}
									aria-pressed={tab === source}
									onClick={() => {
										setTab(source)
										setPage(1)
									}}
								>
									{
										{
											intake: 'Заявки',
											mail: 'Почта',
											support: 'Поддержка',
											tasks: 'Задачи',
											chat: 'Мессенджер'
										}[source]
									}
									<span aria-hidden="true">
										{' '}
										·{' '}
										{source === 'chat'
											? (counts[4] ?? '…')
											: source === 'intake'
												? (counts[1] ?? '…')
												: source === 'mail'
													? (counts[3] ?? '…')
													: source === 'support'
														? (counts[2] ?? '…')
														: (counts[0] ?? '…')}
									</span>
								</Button>
							)
						)}
					</div>
					<p role={partial ? 'status' : undefined}>
						{partial
							? `Известно непрочитанных: ${count}. Часть счётчиков пока недоступна.`
							: `Всего непрочитанных во всех разделах: ${count}`}
					</p>
					<div className={styles.controls}>
						<Button
							variant="secondary"
							disabled={
								!verified ||
								busy ||
								chatRead.locked ||
								(!count && !partial)
							}
							onClick={() => void markAll()}
						>
							Отметить все прочитанными
						</Button>
					</div>
					{bulkFailures.length > 0 && (
						<p role="alert">
							Не удалось подтвердить отметку в разделах{' '}
							{bulkFailures.map(source => sourceLabels[source]).join(', ')}
							. Обновите уведомления или повторите действие.
						</p>
					)}
					<CommandNotice command={chatRead} />
					{tab === 'all' ? (
						<>
							<div className={styles.controls}>
								<label>
									<input
										type="checkbox"
										checked={unread}
										onChange={event => setUnread(event.target.checked)}
									/>
									Только непрочитанные
								</label>
								<Button variant="secondary" onClick={() => void refresh()}>
									Обновить
								</Button>
							</div>
							<p>
								Последние события каждого раздела. Полная история доступна
								во вкладках выше.
							</p>
							<ul className={styles.items}>
								{recent
									.filter(item => !unread || item.readAt === null)
									.map(item => (
										<li
											key={item.id}
											className={
												item.readAt === null ? styles.unread : undefined
											}
										>
											<span className={styles.kind}>
												{sourceLabels[item.source]}
											</span>
											<Link
												href={item.href}
												onClick={event => {
													if (!current() || busy || chatRead.locked) {
														event.preventDefault()
														return
													}
													setOpen(false)
												}}
											>
												{item.title}
											</Link>
											<span>
												{new Date(item.at).toLocaleString('ru-RU')}
											</span>
											<Button
												variant="secondary"
												disabled={busy || chatRead.locked || !item.canMark}
												onClick={() => void item.mark()}
											>
												{item.readAt === null
													? 'Отметить прочитанным'
													: item.canMark
														? 'Отметить непрочитанным'
														: 'Прочитано'}
											</Button>
										</li>
									))}
							</ul>
							{!recent.some(item => !unread || item.readAt === null) ? (
								<p>
									{partial
										? 'Ожидаем доступные события…'
										: 'Уведомлений пока нет.'}
								</p>
							) : null}
						</>
					) : tab === 'tasks' ? (
						taskContent
					) : (
						<>
							<div className={styles.controls}>
								<label>
									<input
										type="checkbox"
										checked={unread}
										disabled={busy}
										onChange={event => {
											setUnread(event.target.checked)
											setPage(1)
										}}
									/>
									Только непрочитанные
								</label>
								<Button
									variant="secondary"
									disabled={busy || query.isFetching}
									onClick={() => {
										void refresh()
									}}
								>
									Обновить
								</Button>
							</div>
							{tab === 'intake' && deniedIntake ? (
								<p>Недостаточно прав для просмотра заявок.</p>
							) : tab === 'mail' && deniedMail ? (
								<p>Недостаточно прав для просмотра почты.</p>
							) : query.isError ||
							  (tab === 'mail' &&
									(mailContext.capabilities.isError ||
										mailHead.isError)) ? (
								<p role="alert">
									Не удалось загрузить уведомления. Попробуйте обновить
									список.
								</p>
							) : !query.data || (tab === 'mail' && !canMail) ? (
								<p role="status">Загружаем уведомления…</p>
							) : (
								<>
									<p>
										Всего: {query.data.total} · Непрочитанных:{' '}
										{query.data.unreadCount}
									</p>
									{query.data.items.length ? (
										<ul className={styles.items}>
											{query.data.items.map(item => (
												<li
													key={item.id}
													className={
														item.readAt === null
															? styles.unread
															: undefined
													}
												>
													<span className={styles.kind}>
														{eventLabels[tab]}
													</span>
													<Link
														href={notificationHref(
															tab,
															item,
															context.workspace.workspaceId
														)}
														onClick={event => {
															if (
																!current() ||
																busy ||
																(tab === 'mail' &&
																	(!canMail || !mailContext.current()))
															) {
																event.preventDefault()
																return
															}
															setOpen(false)
														}}
													>
														{item.title}
													</Link>
													<span>
														{new Date(item.createdAt).toLocaleString(
															'ru-RU'
														)}
													</span>
													<Button
														variant="secondary"
														disabled={
															busy ||
															((tab === 'support' || tab === 'chat') &&
																item.readAt !== null) ||
															chatRead.locked
														}
														onClick={() => void mark(tab, item)}
													>
														{item.readAt === null
															? 'Отметить прочитанным'
															: tab === 'support' || tab === 'chat'
																? 'Прочитано'
																: 'Отметить непрочитанным'}
													</Button>
												</li>
											))}
										</ul>
									) : (
										<p>Уведомлений пока нет.</p>
									)}
									<div className={styles.controls}>
										<Button
											variant="secondary"
											disabled={busy || page <= 1}
											onClick={() => {
												setPage(n => n - 1)
											}}
										>
											Назад
										</Button>
										<span>
											{page} /{' '}
											{Math.max(1, Math.ceil(query.data.total / 10))}
										</span>
										<Button
											variant="secondary"
											disabled={busy || page * 10 >= query.data.total}
											onClick={() => {
												setPage(n => n + 1)
											}}
										>
											Далее
										</Button>
									</div>
								</>
							)}
						</>
					)}
				</div>
			</Drawer>
		</>
	)
}
