import { Prisma } from '@prisma/crm-sales-client';
import type { SalesAccess } from './sales-access';

// The API represents individual amounts as JSON numbers in kopecks.
export const MAX_MINOR = Number.MAX_SAFE_INTEGER;

export function parseRublesToMinor(value: string): number | null {
	const parts = /^(\d{1,14})(?:[.,](\d{1,2}))?$/.exec(value);
	if (!parts) return null;
	const amount = BigInt(parts[1]) * 100n + BigInt((parts[2] ?? '').padEnd(2, '0'));
	return amount <= BigInt(MAX_MINOR) ? Number(amount) : null;
}

// Across many deals an exact sum can be larger than any individual amount.
export function aggregateMinor(amount: bigint): number | string {
	return amount <= BigInt(MAX_MINOR) ? Number(amount) : amount.toString();
}

// PostgreSQL returns NUMERIC for SUM(bigint). Prisma's groupBy narrows it to
// int64, even when every individual amount fits. Read exact aggregate text.
export function activeMoneyReportScope(access: SalesAccess, pipelineId?: string) {
	const actor = access.dataScope === 'ALL' ? Prisma.empty
		: access.dataScope === 'TEAM' && access.teamIds.length
			? Prisma.sql`AND (assigned_to_subject = ${access.subject} OR team_id IN (${Prisma.join(access.teamIds.map(id => Prisma.sql`${id}::uuid`))}))`
			: Prisma.sql`AND assigned_to_subject = ${access.subject}`;
	return Prisma.sql`workspace_id = ${access.workspaceId}::uuid AND archived_at IS NULL
		${actor} ${pipelineId ? Prisma.sql`AND pipeline_id = ${pipelineId}::uuid` : Prisma.empty}`;
}

export type StatusAmount = {
	status: string;
	assignedToSubject: string | null;
	count: bigint;
	amountMinor: string;
};

export function amountsByStatus(
	tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
	scope: Prisma.Sql,
	period: { createdFrom: string; createdTo: string } | null,
	subjects?: string[]
) {
	const dates = period
		? Prisma.sql`AND created_at >= ${period.createdFrom}::timestamp AND created_at < ${period.createdTo}::timestamp`
		: Prisma.empty;
	const employees = subjects
		? Prisma.sql`AND assigned_to_subject IN (${Prisma.join(subjects)})`
		: Prisma.empty;
	return tx.$queryRaw<StatusAmount[]>(Prisma.sql`
		SELECT status, ${subjects ? Prisma.sql`assigned_to_subject` : Prisma.sql`NULL::text`} AS "assignedToSubject",
			count(*) AS count, sum(amount_minor)::text AS "amountMinor"
		FROM crm_sales.deals WHERE ${scope} ${dates} ${employees}
		GROUP BY status ${subjects ? Prisma.sql`, assigned_to_subject` : Prisma.empty}
	`);
}

export function amountsByLossReason(
	tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
	scope: Prisma.Sql,
	from: Date | null,
	to: Date | null
) {
	const dates = from && to
		? Prisma.sql`AND (lost_at IS NULL OR (lost_at >= ${from.toISOString()}::timestamp AND lost_at < ${to.toISOString()}::timestamp))`
		: Prisma.empty;
	return tx.$queryRaw<{ reasonId: string | null; unknownDate: boolean; count: bigint; amountMinor: string }[]>(Prisma.sql`
		SELECT CASE WHEN lost_at IS NOT NULL THEN loss_reason_id END AS "reasonId",
			lost_at IS NULL AS "unknownDate", count(*) AS count, sum(amount_minor)::text AS "amountMinor"
		FROM crm_sales.deals WHERE ${scope} AND status = 'LOST' ${dates}
		GROUP BY "reasonId", "unknownDate"
	`);
}
