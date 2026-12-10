import {
	Injectable,
	NotFoundException,
	ForbiddenException
} from '@nestjs/common';
import {
	assertIntakePermission,
	type IntakeAuthorization
} from '../access/intake-authorization.client';
import { CrmIntakePrismaService } from '../prisma/crm-intake-prisma.service';
import { sharedIntakeEntryScope } from '../intake/intake.service';
import type {
	InboxNotificationsQuery,
	InboxNotificationsReadAllDto,
	InboxNotificationReadDto,
	InboxNotificationEntryReadDto
} from './inbox-notifications.dto';

@Injectable()
export class InboxNotificationsService {
	constructor(private readonly prisma: CrmIntakePrismaService) {}
	private scope(access: IntakeAuthorization, workspaceId: string) {
		assertIntakePermission(access, 'intake:read');
		if (access.workspaceId !== workspaceId) throw new ForbiddenException();
		return { workspaceId, entry: sharedIntakeEntryScope(access) };
	}
	async list(access: IntakeAuthorization, query: InboxNotificationsQuery) {
		const scope = this.scope(access, query.workspaceId);
		const unread = {
			reads: {
				none: { recipientSubject: access.subject, readAt: { not: null } }
			}
		};
		const where = {
			...scope,
			...(query.unreadOnly === 'true' ? unread : {})
		};
		return this.prisma.$transaction(
			async tx => {
				const [total, unreadCount, rows] = await Promise.all([
					tx.inboxNotification.count({ where }),
					tx.inboxNotification.count({ where: { ...scope, ...unread } }),
					tx.inboxNotification.findMany({
						where,
						orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
						skip: (query.page - 1) * query.pageSize,
						take: query.pageSize,
						include: {
							entry: { select: { title: true } },
							reads: { where: { recipientSubject: access.subject } }
						}
					})
				]);
				return {
					schemaVersion: 1,
					workspaceId: query.workspaceId,
					page: query.page,
					pageSize: query.pageSize,
					total,
					unreadCount,
					items: rows.map(row => ({
						id: row.id,
						entryId: row.entryId,
						title: row.entry.title,
						createdAt: row.createdAt.toISOString(),
						readAt: row.reads[0]?.readAt?.toISOString() ?? null
					}))
				};
			},
			{ isolationLevel: 'RepeatableRead' }
		);
	}
	async readAll(
		access: IntakeAuthorization,
		dto: InboxNotificationsReadAllDto
	) {
		const scope = this.scope(access, dto.workspaceId);
		const now = new Date();
		const through = new Date(
			Math.min(now.getTime(), Date.parse(dto.throughAt))
		);
		const updated = await this.prisma.$transaction(
			async (tx) => {
				const rows = await tx.inboxNotification.findMany({
					where: {
						...scope,
						createdAt: { lte: through },
						reads: {
							none: {
								recipientSubject: access.subject,
								readAt: { not: null }
							}
						}
					},
					select: { id: true }
				});
				if (!rows.length) return 0;
				return tx.$executeRaw`
				INSERT INTO crm_intake.inbox_notification_reads
					(workspace_id,notification_id,recipient_subject,read_at)
				SELECT ${dto.workspaceId}::uuid, ids.id::uuid, ${access.subject}, ${now}
				FROM jsonb_array_elements_text(${JSON.stringify(rows.map((row) => row.id))}::jsonb) AS ids(id)
				ORDER BY ids.id
				ON CONFLICT (notification_id,recipient_subject) DO UPDATE
				SET read_at=EXCLUDED.read_at WHERE inbox_notification_reads.read_at IS NULL
			`;
			},
			{ isolationLevel: 'RepeatableRead' }
		);
		return { schemaVersion: 1, workspaceId: dto.workspaceId, updated };
	}
	async setRead(
		access: IntakeAuthorization,
		id: string,
		dto: InboxNotificationReadDto
	) {
		const scope = this.scope(access, dto.workspaceId);
		return this.prisma.$transaction(async tx => {
			const notification = await tx.inboxNotification.findFirst({
				where: { id, ...scope }
			});
			if (!notification) throw new NotFoundException();
			const row = await tx.inboxNotificationRead.upsert({
				where: {
					notificationId_recipientSubject: {
						notificationId: id,
						recipientSubject: access.subject
					}
				},
				create: {
					notificationId: id,
					workspaceId: dto.workspaceId,
					recipientSubject: access.subject,
					readAt: dto.read ? new Date() : null
				},
				update: { readAt: dto.read ? new Date() : null }
			});
			return {
				schemaVersion: 1,
				workspaceId: dto.workspaceId,
				id,
				readAt: row.readAt?.toISOString() ?? null
			};
		});
	}
	async setEntryRead(
		access: IntakeAuthorization,
		entryId: string,
		dto: InboxNotificationEntryReadDto
	) {
		const scope = this.scope(access, dto.workspaceId);
		return this.prisma.$transaction(
			async tx => {
				const entry = await tx.inboxEntry.findFirst({
					where: { id: entryId, ...scope.entry },
					select: { id: true }
				});
				if (!entry) throw new NotFoundException();
				const notification = await tx.inboxNotification.findFirst({
					where: { workspaceId: dto.workspaceId, entryId },
					select: { id: true }
				});
				if (!notification)
					return {
						schemaVersion: 1,
						workspaceId: dto.workspaceId,
						entryId,
						notificationId: null,
						readAt: null
					};
				const row = await tx.inboxNotificationRead.upsert({
					where: {
						notificationId_recipientSubject: {
							notificationId: notification.id,
							recipientSubject: access.subject
						}
					},
					create: {
						notificationId: notification.id,
						workspaceId: dto.workspaceId,
						recipientSubject: access.subject,
						readAt: new Date()
					},
					update: { readAt: new Date() }
				});
				return {
					schemaVersion: 1,
					workspaceId: dto.workspaceId,
					entryId,
					notificationId: notification.id,
					readAt: row.readAt!.toISOString()
				};
			},
			{ isolationLevel: 'RepeatableRead' }
		);
	}
}
