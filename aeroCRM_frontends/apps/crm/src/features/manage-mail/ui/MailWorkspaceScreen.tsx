'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
	listConfiguredMailFolders,
	listMailboxMessages
} from '@/entities/mail/api/mail.api'
import type {
	MailMailbox,
	MailMessageDetail
} from '@/entities/mail/model/mail.contract'
import { useDirtyFormGuard } from '@/shared/lib/dirty-form'
import { isUuidV4 } from '@/shared/lib/contract'
import {
	Button,
	Drawer,
	PageHeader,
	ScreenState,
	SelectField
} from '@/shared/ui'
import { useMailAvailability } from '../model/use-mail-availability'
import { MailComposer, mailStateLabel } from './MailComposer'
import { MailMessageReader } from './MailMessageReader'
import styles from './Mail.module.scss'

export const MailWorkspaceScreen = () => {
	return (
		<Suspense
			fallback={<ScreenState variant="loading" title="Загружаем почту…" />}
		>
			<MailWorkspaceSession />
		</Suspense>
	)
}

const MailWorkspaceSession = () => {
	const mail = useMailAvailability()
	const params = useSearchParams() ?? new URLSearchParams()
	const matching =
		params.get('workspaceId') === mail.context.workspace.workspaceId
	const mailboxId =
		matching && isUuidV4(params.get('mailboxId'))
			? params.get('mailboxId')
			: null
	const messageId =
		matching && isUuidV4(params.get('messageId'))
			? params.get('messageId')
			: null
	return (
		<MailWorkspace
			key={`${JSON.stringify(mail.context.key)}:${mailboxId ?? ''}:${messageId ?? ''}`}
			mail={mail}
			initialMailboxId={mailboxId}
			initialMessageId={messageId}
		/>
	)
}

const MailWorkspace = ({
	mail,
	initialMailboxId,
	initialMessageId
}: {
	mail: ReturnType<typeof useMailAvailability>
	initialMailboxId: string | null
	initialMessageId: string | null
}) => {
	const { context } = mail
	const client = useQueryClient()
	const guard = useDirtyFormGuard()
	const [chosenMailboxId, setChosenMailboxId] = useState<string | null>(
		initialMailboxId
	)
	const [folder, setFolder] = useState('INBOX')
	const [cursor, setCursor] = useState<string | undefined>()
	const [headId, setHeadId] = useState<string | null>(null)
	const [selected, setSelected] = useState<string | null>(initialMessageId)
	const [compose, setCompose] = useState<{
		mailbox: MailMailbox
		reply?: MailMessageDetail
	} | null>(null)
	const mailbox = chosenMailboxId
		? mail.available.find(item => item.id === chosenMailboxId)
		: mail.available[0]
	const mailboxId = mailbox?.id
	const configuredFolders = useQuery({
		queryKey: ['mail-configured-folders', ...context.key, mailboxId],
		enabled: mail.enabled && !!mailboxId,
		queryFn: () =>
			listConfiguredMailFolders(
				context.session!.accessToken,
				context.workspace.workspaceId,
				mailboxId!
			),
		staleTime: 0,
		retry: false
	})
	const imapFolder = isUuidV4(folder)
	const folderLabel = imapFolder
		? (configuredFolders.data?.items.find(item => item.id === folder)
				?.path ?? 'Папка сервера')
		: folder === 'INBOX'
			? 'Входящие письма'
			: 'Отправленные письма'
	const queryKey = [
		'mail-workspace-messages',
		...context.key,
		mailboxId,
		folder
	]
	const messages = useQuery({
		queryKey: [...queryKey, cursor],
		enabled: mail.enabled && !!mailboxId,
		queryFn: () =>
			listMailboxMessages(
				context.session!.accessToken,
				context.workspace.workspaceId,
				mailboxId!,
				folder,
				cursor
			),
		gcTime: 0,
		staleTime: 0,
		retry: false,
		refetchInterval: query =>
			!mail.enabled || !mailboxId || query.state.error
				? false
				: query.state.data?.items.some(
							item => item.state === 'QUEUED' || item.state === 'SENDING'
					  )
					? 3000
					: 5000
	})
	const head = useQuery({
		queryKey: [...queryKey, undefined],
		enabled: mail.enabled && !!mailboxId && !!cursor,
		queryFn: () =>
			listMailboxMessages(
				context.session!.accessToken,
				context.workspace.workspaceId,
				mailboxId!,
				folder
			),
		gcTime: 0,
		staleTime: 0,
		retry: false,
		refetchInterval: query =>
			mail.enabled && !!mailboxId && !query.state.error ? 5000 : false
	})
	const firstId = messages.data?.items[0]?.id ?? null
	if (!cursor && !messages.isError && messages.data && headId !== firstId)
		setHeadId(firstId)
	const newMessages =
		!!cursor &&
		!head.isError &&
		!!head.data?.items[0] &&
		head.data.items[0].id !== headId
	const senders =
		mail.enabled &&
		context.workspace.canWrite &&
		!context.capabilities.isFetching &&
		context.capabilities.data?.mailPermissions.includes('mail:send')
			? mail.available.filter(
					item =>
						item.state === 'ACTIVE' && item.permissions.includes('send')
				)
			: []
	const canSend =
		!!mailboxId && senders.some(item => item.id === mailboxId)
	const refresh = async () => {
		if (!(await mail.refresh()) || !context.current()) return
		await Promise.all([
			client.invalidateQueries({ queryKey }),
			mailboxId ? configuredFolders.refetch() : undefined
		])
	}
	const resetList = () => {
		setCursor(undefined)
		setHeadId(null)
		setSelected(null)
		setCompose(null)
	}
	const replyContacts = (compose?.reply?.links ?? [])
		.filter(link => link.state === 'LINKED' && !!link.contactId)
		.map(link => ({
			id: link.contactId!,
			label: `${link.externalEmail} · ${link.contactId}`
		}))
		.filter(
			(item, index, all) =>
				all.findIndex(other => other.id === item.id) === index
		)
	const replyContactId =
		replyContacts.length === 1 ? replyContacts[0].id : null
	return (
		<div className={styles.stack}>
			<PageHeader
				title="Почта"
				description="Переписка в рабочих ящиках."
				actions={
					mail.enabled ? (
						<div className={styles.actions}>
							<Button
								disabled={!canSend}
								onClick={() => {
									if (mailbox && canSend) setCompose({ mailbox })
								}}
							>
								Написать письмо
							</Button>
							<Button
								variant="secondary"
								disabled={mail.mailboxes.isFetching || messages.isFetching}
								onClick={() => void refresh()}
							>
								Обновить
							</Button>
						</div>
					) : undefined
				}
			/>
			{!mail.enabled ? (
				<ScreenState
					variant={
						mail.loading
							? 'loading'
							: context.capabilities.isError || mail.mailboxes.isError
								? 'error'
								: 'empty'
					}
					title={
						mail.loading ? 'Проверяем доступ к почте…' : 'Почта недоступна'
					}
					description={mail.reason}
					action={
						!mail.loading ? (
							<Button
								variant="secondary"
								onClick={() => void mail.refresh()}
							>
								Повторить проверку
							</Button>
						) : undefined
					}
				/>
			) : (
				<section className={styles.panel} aria-label="Почтовый ящик">
					<SelectField
						label="Почтовый ящик"
						value={mailboxId ?? ''}
						onChange={event => {
							const next = event.target.value
							guard.confirmDiscard(() => {
								setChosenMailboxId(next)
								if (imapFolder) setFolder('INBOX')
								resetList()
							})
						}}
					>
						{!mailboxId ? (
							<option value="">Выберите доступный ящик</option>
						) : null}
						{mail.available.map(item => (
							<option key={item.id} value={item.id}>
								{item.displayName} — {item.address}
							</option>
						))}
					</SelectField>
					{mailbox?.state === 'REAUTH_REQUIRED' ? (
						<p role="status">
							История писем доступна. Чтобы получать новые письма и
							отправлять ответы, переподключите ящик в «Настройки → Почта».
						</p>
					) : mailbox?.safeErrorCode === 'MAIL_WORKSPACE_READ_ONLY' ? (
						<p role="status">
							Получение приостановлено: пространство доступно только для
							чтения.
						</p>
					) : mailbox?.syncStatus === 'ERROR' ? (
						<p role="status">
							Обновление ящика завершилось ошибкой. Сохранённая переписка
							доступна; проверьте подключение в «Настройки → Почта».
						</p>
					) : mailbox?.syncStatus === 'NOT_CONFIGURED' ? (
						<p role="status">
							Ящик подключён. Импорт писем ещё не начался: выберите папки в
							«Настройки → Почта → Папки и импорт».{' '}
							<Link href="/settings#mail">Открыть настройки почты</Link>
						</p>
					) : null}
					{mailbox?.state === 'ACTIVE' &&
					mailbox.safeErrorCode !== 'MAIL_WORKSPACE_READ_ONLY' &&
					['IDLE', 'SYNCING', 'BACKFILL', 'CURRENT'].includes(
						mailbox.syncStatus
					) ? (
						<p className={styles.muted}>
							Список писем обновляется автоматически.
						</p>
					) : null}
					<div className={styles.actions} aria-label="Папки почты">
						{(['INBOX', 'SENT'] as const).map(value => (
							<Button
								key={value}
								variant={folder === value ? 'primary' : 'secondary'}
								aria-pressed={folder === value}
								onClick={() =>
									guard.confirmDiscard(() => {
										setFolder(value)
										resetList()
									})
								}
							>
								{value === 'INBOX' ? 'Входящие' : 'Отправленные'}
							</Button>
						))}
					</div>
					{configuredFolders.data?.items.length ? (
						<SelectField
							label="Папки на почтовом сервере"
							value={imapFolder ? folder : ''}
							onChange={event => {
								const next = event.target.value
								guard.confirmDiscard(() => {
									setFolder(next || 'INBOX')
									resetList()
								})
							}}
						>
							<option value="">Выберите папку</option>
							{configuredFolders.data.items.map(item => (
								<option key={item.id} value={item.id}>
									{item.path}
									{item.selected ? '' : ' · история'}
								</option>
							))}
						</SelectField>
					) : null}
					{configuredFolders.isError ? (
						<div role="status" className={styles.actions}>
							Список папок недоступен.
							<Button
								variant="secondary"
								onClick={() => void configuredFolders.refetch()}
							>
								Повторить загрузку папок
							</Button>
						</div>
					) : null}
					{newMessages ? (
						<Button
							variant="secondary"
							onClick={() => setCursor(undefined)}
						>
							Есть новые письма · К началу
						</Button>
					) : null}
					{!mailboxId ? (
						<p className={styles.muted}>
							Выбранный ящик больше недоступен. Выберите другой доступный
							ящик.
						</p>
					) : messages.isError || !messages.data ? (
						<ScreenState
							compact
							variant={messages.isError ? 'error' : 'loading'}
							title={
								messages.isError
									? 'Не удалось загрузить письма'
									: 'Загружаем письма…'
							}
							action={
								messages.isError ? (
									<Button onClick={() => void refresh()}>Повторить</Button>
								) : undefined
							}
						/>
					) : (
						<>
							{!messages.data.items.length ? (
								<p className={styles.muted}>
									{imapFolder
										? 'В этой папке пока нет писем.'
										: folder === 'INBOX'
											? 'Входящих писем пока нет.'
											: 'Отправленных писем пока нет.'}
								</p>
							) : (
								<ul className={styles.list} aria-label={folderLabel}>
									{messages.data.items.map(message => (
										<li className={styles.item} key={message.id}>
											<div className={styles.row}>
												<span>
													{new Date(
														message.sentAt ?? message.receivedAt
													).toLocaleString('ru-RU')}
												</span>
												{message.state ? (
													<span>{mailStateLabel[message.state]}</span>
												) : null}
											</div>
											<Button
												variant="ghost"
												onClick={() => setSelected(message.id)}
											>
												{message.subject || 'Без темы'}
											</Button>
											<div className={styles.muted}>
												{(message.direction === 'INBOUND'
													? message.from
													: message.to
												)
													.map(address => address.email)
													.join(', ')}
												{message.attachmentCount
													? ` · Вложений: ${message.attachmentCount}`
													: ''}
											</div>
										</li>
									))}
								</ul>
							)}
							<div className={styles.actions}>
								{cursor ? (
									<Button
										variant="secondary"
										onClick={() => setCursor(undefined)}
									>
										К началу
									</Button>
								) : null}
								{messages.data.nextCursor ? (
									<Button
										variant="secondary"
										onClick={() => setCursor(messages.data!.nextCursor!)}
									>
										Далее
									</Button>
								) : null}
							</div>
						</>
					)}
				</section>
			)}
			{mail.enabled && mailboxId && selected ? (
				<Drawer isOpen title="Письмо" onClose={() => setSelected(null)}>
					<MailMessageReader
						key={`${mailboxId}:${selected}`}
						id={selected}
						expectedMailboxId={mailboxId}
						replyMailboxIds={senders.map(item => item.id)}
						onReply={
							canSend && mailbox
								? message => setCompose({ mailbox, reply: message })
								: undefined
						}
					/>
				</Drawer>
			) : null}
			{compose ? (
				<MailComposer
					key={`${context.key.join(':')}:${compose.mailbox.id}:${compose.reply?.id ?? 'new'}`}
					contactId={replyContactId}
					email={null}
					mailboxes={[compose.mailbox]}
					accessBlocked={
						!mail.enabled ||
						mail.mailboxes.isFetching ||
						!senders.some(item => item.id === compose.mailbox.id)
					}
					onRecheckAccess={() => void mail.refresh()}
					reply={compose.reply}
					replyContacts={replyContacts}
					onClose={() => {
						setCompose(null)
						void refresh()
					}}
					onQueued={() => void refresh()}
				/>
			) : null}
		</div>
	)
}
