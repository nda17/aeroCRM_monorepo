import {
	IsBoolean,
	IsDateString,
	Matches,
	IsIn,
	IsUUID,
	ValidateIf
} from 'class-validator';
import { ReminderPageQuery } from '../reminders/reminder-rules.dto';
import { WorkspaceQuery } from '../sales/sales.dto';

export class TaskNotificationsQuery extends ReminderPageQuery {
	@IsIn(['true', 'false']) unreadOnly: 'true' | 'false' = 'false';
}
export class TaskNotificationsReadAllDto extends WorkspaceQuery {
	@ValidateIf((_object, value) => value !== null)
	@IsUUID('4')
	actorMembershipId!: string | null;
	@Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
	@IsDateString({ strict: true, strictSeparator: true })
	throughAt!: string;
}

export class TaskNotificationReadDto extends WorkspaceQuery {
	@ValidateIf((_object, value) => value !== null)
	@IsUUID('4')
	actorMembershipId!: string | null;
	@IsBoolean() read!: boolean;
}
