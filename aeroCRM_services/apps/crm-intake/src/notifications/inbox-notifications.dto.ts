import {
	IsBoolean,
	IsDateString,
	Matches,
	IsIn,
	IsOptional,
	Equals,
	IsUUID
} from 'class-validator';
import { IntakePageQuery } from '../intake/intake.dto';
export class InboxNotificationsQuery extends IntakePageQuery {
	@IsOptional() @IsIn(['true', 'false']) unreadOnly?: string;
}
export class InboxNotificationsReadAllDto {
	@Equals(1) schemaVersion!: 1;
	@IsUUID('4') workspaceId!: string;
	@Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
	@IsDateString({ strict: true, strictSeparator: true })
	throughAt!: string;
}

export class InboxNotificationReadDto {
	@Equals(1) schemaVersion!: 1;
	@IsUUID('4') workspaceId!: string;
	@IsBoolean() read!: boolean;
}
export class InboxNotificationEntryReadDto {
	@Equals(1) schemaVersion!: 1;
	@IsUUID('4') workspaceId!: string;
}
