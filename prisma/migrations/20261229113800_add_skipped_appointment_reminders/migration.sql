ALTER TABLE "Appointment"
ADD COLUMN "remindersSkipped" JSONB NOT NULL DEFAULT '[]';
