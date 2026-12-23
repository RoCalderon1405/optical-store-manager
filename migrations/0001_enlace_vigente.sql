DROP INDEX `enlace_paciente`;--> statement-breakpoint
CREATE UNIQUE INDEX `enlace_vigente` ON `enlace_registro` (`paciente_id`) WHERE usado_en IS NULL;