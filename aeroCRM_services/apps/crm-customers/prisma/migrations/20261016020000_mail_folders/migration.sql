BEGIN;

ALTER TABLE crm_customers.mail_folders
  DROP CONSTRAINT mail_folders_kind_check,
  ADD CONSTRAINT mail_folders_kind_check CHECK (kind IN ('INBOX', 'SENT', 'OTHER'));

DROP INDEX crm_customers.mail_selected_folder_kind;

ALTER TABLE crm_customers.mail_messages ADD COLUMN provider_message_key VARCHAR(64);

CREATE INDEX mail_messages_folder_created_at_idx
  ON crm_customers.mail_messages (workspace_id, folder_id, created_at, id);

COMMIT;
