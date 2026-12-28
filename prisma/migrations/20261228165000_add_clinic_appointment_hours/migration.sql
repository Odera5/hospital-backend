ALTER TABLE "Clinic"
ADD COLUMN "appointmentOpeningTime" TEXT NOT NULL DEFAULT '09:00',
ADD COLUMN "appointmentClosingTime" TEXT NOT NULL DEFAULT '17:00';
