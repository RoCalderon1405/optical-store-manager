CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `bitacora` (
	`id` text PRIMARY KEY NOT NULL,
	`optica_id` text NOT NULL,
	`usuario_id` text NOT NULL,
	`accion` text NOT NULL,
	`entidad_id` text DEFAULT '' NOT NULL,
	`detalle` text,
	`creado_en` integer NOT NULL,
	FOREIGN KEY (`optica_id`) REFERENCES `optica`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `bitacora_optica` ON `bitacora` (`optica_id`,`creado_en`);--> statement-breakpoint
CREATE TABLE `consentimiento` (
	`id` text PRIMARY KEY NOT NULL,
	`optica_id` text NOT NULL,
	`paciente_id` text NOT NULL,
	`enlace_id` text NOT NULL,
	`aviso_version` integer NOT NULL,
	`aviso_texto` text NOT NULL,
	`firmante` text NOT NULL,
	`es_tutor` integer NOT NULL,
	`aceptado_en` integer NOT NULL,
	FOREIGN KEY (`optica_id`) REFERENCES `optica`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`paciente_id`) REFERENCES `paciente`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `consentimiento_enlace` ON `consentimiento` (`enlace_id`);--> statement-breakpoint
CREATE INDEX `consentimiento_paciente` ON `consentimiento` (`paciente_id`);--> statement-breakpoint
CREATE TABLE `enlace_registro` (
	`id` text PRIMARY KEY NOT NULL,
	`optica_id` text NOT NULL,
	`paciente_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`vence` integer NOT NULL,
	`usado_en` integer,
	`creado_en` integer NOT NULL,
	FOREIGN KEY (`optica_id`) REFERENCES `optica`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`paciente_id`) REFERENCES `paciente`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `enlace_registro_token_hash_unique` ON `enlace_registro` (`token_hash`);--> statement-breakpoint
CREATE INDEX `enlace_paciente` ON `enlace_registro` (`paciente_id`);--> statement-breakpoint
CREATE TABLE `optica` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`nombre` text NOT NULL,
	`telefono` text DEFAULT '' NOT NULL,
	`correo` text DEFAULT '' NOT NULL,
	`direccion` text DEFAULT '' NOT NULL,
	`zona` text DEFAULT 'America/Mexico_City' NOT NULL,
	`color_primario` text DEFAULT '#1F2937' NOT NULL,
	`color_acento` text DEFAULT '#4B5563' NOT NULL,
	`logo_version` integer DEFAULT 0 NOT NULL,
	`aviso` text DEFAULT '' NOT NULL,
	`aviso_version` integer DEFAULT 0 NOT NULL,
	`configurada` integer DEFAULT false NOT NULL,
	`creado_en` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `optica_slug_unique` ON `optica` (`slug`);--> statement-breakpoint
CREATE TABLE `optica_logo` (
	`optica_id` text PRIMARY KEY NOT NULL,
	`logo` text NOT NULL,
	`logo_tipo` text NOT NULL,
	`icono` text NOT NULL,
	FOREIGN KEY (`optica_id`) REFERENCES `optica`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `paciente` (
	`id` text PRIMARY KEY NOT NULL,
	`optica_id` text NOT NULL,
	`nombre` text NOT NULL,
	`telefono` text NOT NULL,
	`correo` text DEFAULT '' NOT NULL,
	`nacimiento` text,
	`ocupacion` text DEFAULT '' NOT NULL,
	`tutor` text DEFAULT '' NOT NULL,
	`antecedentes` text,
	`notas` text DEFAULT '' NOT NULL,
	`estado` text DEFAULT 'pendiente' NOT NULL,
	`busqueda` text NOT NULL,
	`creado_por` text NOT NULL,
	`creado_en` integer NOT NULL,
	FOREIGN KEY (`optica_id`) REFERENCES `optica`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `paciente_optica` ON `paciente` (`optica_id`,`creado_en`);--> statement-breakpoint
CREATE TABLE `rate_limit` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`count` integer NOT NULL,
	`last_request` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rate_limit_key_unique` ON `rate_limit` (`key`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_user` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`optica_id` text NOT NULL,
	`rol` text DEFAULT 'optometrista' NOT NULL,
	`acceso_total` integer DEFAULT false NOT NULL,
	`activo` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`optica_id`) REFERENCES `optica`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE INDEX `user_optica` ON `user` (`optica_id`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier` ON `verification` (`identifier`);