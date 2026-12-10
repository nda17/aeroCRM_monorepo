'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Drawer, ScreenState } from '@/shared/ui'
import { useDirtyForm } from '@/shared/lib/dirty-form'
import { listMailFolders, mailCommand } from '@/entities/mail/api/mail.api'
import {
	parseMailMailboxResult,
	type MailMailbox,
	type MailFolder
} from '@/entities/mail/model/mail.contract'
import {
	newMailCommand,
	isMailAccessDenied,
	useMailCommand,
	useMailContext
} from '../model/use-mail-context'
import { MailCommandNotice } from './MailCommandNotice'
import styles from './Mail.module.scss'

export const MailboxFolders = (props: {
	mailbox: MailMailbox
	onClose: () => void
	onSaved: () => void
}) => {
	const context = useMailContext()
	const folders = useQuery({
		queryKey: ['mail-folders', ...context.key, props.mailbox.id],
		queryFn: () =>
			listMailFolders(
				context.session!.accessToken,
				context.workspace.workspaceId,
				props.mailbox.id
			),
		enabled: !!context.session,
		retry: false,
		gcTime: 0,
		staleTime: 0
	})
	return folders.data && !isMailAccessDenied(folders.error) ? (
		<FolderForm
			{...props}
			folders={folders.data.items}
			stale={folders.isError}
			retry={() => void folders.refetch()}
		/>
	) : (
		<Drawer isOpen title="Папки почтового ящика" onClose={props.onClose}>
			<ScreenState
				variant={folders.isError ? 'error' : 'loading'}
				title={
					folders.isError
						? 'Не удалось получить папки'
						: 'Загружаем папки…'
				}
				action={
					folders.isError ? (
						<Button onClick={() => void folders.refetch()}>
							Повторить
						</Button>
					) : undefined
				}
			/>
		</Drawer>
	)
}
const FolderForm = ({
	mailbox,
	folders,
	stale,
	retry,
	onClose,
	onSaved
}: {
	mailbox: MailMailbox
	folders: MailFolder[]
	stale: boolean
	retry: () => void
	onClose: () => void
	onSaved: () => void
}) => {
	const context = useMailContext()
	const [baseline] = useState(
		() =>
			new Set(
				folders
					.filter(folder => folder.selected)
					.map(folder => folder.path)
			)
	)
	const [selected, setSelected] = useState(baseline)
	const [saved, setSaved] = useState(false)
	const visibleSelection = folders.filter(folder =>
		selected.has(folder.path)
	)
	const dirty =
		selected.size !== baseline.size ||
		[...selected].some(path => !baseline.has(path))
	const form = useDirtyForm({
		dirty: !saved && dirty,
		label: 'Папки почты'
	})
	const build = () => ({
		...newMailCommand(context.workspace.workspaceId),
		expectedVersion: mailbox.version,
		folders: visibleSelection.map(({ path }) => ({ path }))
	})
	const command = useMailCommand(
		context,
		`mail-folders:${mailbox.id}`,
		'mail:manage',
		(token, data: ReturnType<typeof build>) =>
			mailCommand(
				token,
				`/mailboxes/${mailbox.id}/folders`,
				data,
				parseMailMailboxResult,
				'PUT'
			),
		() => {
			setSaved(true)
			form.markClean()
			onSaved()
		}
	)
	const canSave =
		command.enabled &&
		!command.locked &&
		!stale &&
		!!visibleSelection.length
	return (
		<Drawer
			isOpen
			title={`Папки: ${mailbox.address}`}
			onClose={onClose}
			dirtyFormIds={[form.id]}
		>
			<form
				className={styles.stack}
				onSubmit={event => {
					event.preventDefault()
					if (canSave) void command.execute(build)
				}}
			>
				<p>
					Для новых папок загрузим письма за последние 90 дней, затем будем
					получать новые письма. После снятия отметки загруженные письма
					останутся доступны.
				</p>
				{stale ? (
					<div role="alert">
						Не удалось обновить папки. Изменения сохранены в форме.{' '}
						<Button onClick={retry}>Повторить</Button>
					</div>
				) : null}
				{folders.length ? (
					<>
						<div className={styles.actions}>
							<Button
								type="button"
								variant="secondary"
								disabled={
									stale ||
									command.locked ||
									visibleSelection.length === folders.length
								}
								onClick={() =>
									setSelected(new Set(folders.map(folder => folder.path)))
								}
							>
								Выбрать все
							</Button>
							<Button
								type="button"
								variant="secondary"
								disabled={
									stale || command.locked || !visibleSelection.length
								}
								onClick={() => setSelected(new Set())}
							>
								Снять все отметки
							</Button>
						</div>
						<div
							className={styles.stack}
							role="group"
							aria-label="Папки для импорта"
						>
							{folders.map(folder => (
								<label key={folder.path} title={folder.path}>
									<input
										type="checkbox"
										disabled={command.locked || stale}
										checked={selected.has(folder.path)}
										onChange={event => {
											const checked = event.target.checked
											setSelected(previous => {
												const next = new Set(previous)
												if (checked) next.add(folder.path)
												else next.delete(folder.path)
												return next
											})
										}}
									/>{' '}
									{folder.path}
								</label>
							))}
						</div>
					</>
				) : (
					<p>Почтовый сервер не предоставил папки для импорта.</p>
				)}
				<MailCommandNotice command={command} />
				<Button type="submit" disabled={!canSave}>
					Сохранить и начать импорт
				</Button>
			</form>
		</Drawer>
	)
}
