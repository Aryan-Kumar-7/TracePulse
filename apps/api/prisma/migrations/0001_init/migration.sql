-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'MEMBER', 'VIEWER');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'RESOLVED', 'MUTED');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('ACTIVE', 'PAUSED', 'FIRING');

-- CreateEnum
CREATE TYPE "NotificationChannelType" AS ENUM ('SLACK');

-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('P1', 'P2', 'P3');

-- CreateEnum
CREATE TYPE "IncidentChatRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "DeployProvider" AS ENUM ('RENDER', 'VERCEL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "DeployStatus" AS ENUM ('BUILDING', 'READY', 'FAILED', 'CANCELED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "password_hash" TEXT,
    "github_id" TEXT,
    "avatar_url" TEXT,
    "role" "Role" NOT NULL DEFAULT 'MEMBER',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "github_installation_id" INTEGER,
    "github_repo_owner" TEXT,
    "github_repo_name" TEXT,
    "github_default_branch" TEXT DEFAULT 'main',
    "slack_installation_id" TEXT,
    "vercel_installation_id" TEXT,
    "render_installation_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_installations" (
    "id" TEXT NOT NULL,
    "installation_id" INTEGER NOT NULL,
    "account_login" TEXT NOT NULL,
    "account_type" TEXT NOT NULL DEFAULT 'User',
    "account_avatar" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "github_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "slack_installations" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "team_name" TEXT NOT NULL,
    "bot_token" TEXT NOT NULL,
    "bot_user_id" TEXT,
    "scope" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "slack_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vercel_installations" (
    "id" TEXT NOT NULL,
    "configuration_id" TEXT NOT NULL,
    "team_id" TEXT,
    "account_name" TEXT NOT NULL,
    "access_token_encrypted" TEXT NOT NULL,
    "refresh_token_encrypted" TEXT,
    "token_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vercel_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "render_installations" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "api_token_encrypted" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "render_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "rate_limit" INTEGER NOT NULL DEFAULT 1000,
    "last_used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "service_name" TEXT NOT NULL,
    "trace_id" TEXT,
    "error_rate" DOUBLE PRECISION NOT NULL,
    "p99_latency_ms" DOUBLE PRECISION NOT NULL,
    "summary" TEXT NOT NULL,
    "root_cause_markdown" TEXT,
    "status" "IncidentStatus" NOT NULL DEFAULT 'OPEN',
    "severity" "AlertSeverity" NOT NULL DEFAULT 'P2',
    "resolved_at" TIMESTAMP(3),
    "alert_dispatched_at" TIMESTAMP(3),
    "resolved_alert_dispatched_at" TIMESTAMP(3),
    "alert_last_error" TEXT,
    "slack_message_refs" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "suspect_commit_sha" TEXT,
    "suspect_commit_message" TEXT,
    "suspect_commit_author" TEXT,
    "suspect_commit_url" TEXT,
    "github_issue_number" INTEGER,
    "github_issue_url" TEXT,
    "suspect_deployment_id" TEXT,
    "deploy_lag_minutes" INTEGER,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_rules" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "service_name" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "threshold" DOUBLE PRECISION NOT NULL,
    "window_sec" INTEGER NOT NULL DEFAULT 60,
    "status" "AlertStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "alert_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_channels" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "type" "NotificationChannelType" NOT NULL,
    "name" TEXT NOT NULL,
    "webhook_url" TEXT,
    "slack_channel_id" TEXT,
    "slack_channel_name" TEXT,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "min_severity" "AlertSeverity" NOT NULL DEFAULT 'P3',
    "alert_on_open" BOOLEAN NOT NULL DEFAULT true,
    "alert_on_resolve" BOOLEAN NOT NULL DEFAULT true,
    "last_triggered_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "in_app_notifications" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "incident_id" TEXT,
    "event_type" TEXT NOT NULL,
    "severity" "AlertSeverity" NOT NULL DEFAULT 'P2',
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "service_name" TEXT,
    "trace_id" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "in_app_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_chat_messages" (
    "id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "IncidentChatRole" NOT NULL,
    "content" TEXT NOT NULL,
    "provider" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deploy_connections" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "provider" "DeployProvider" NOT NULL,
    "display_name" TEXT NOT NULL,
    "webhook_public_id" TEXT NOT NULL,
    "webhook_secret_encrypted" TEXT NOT NULL,
    "api_token_encrypted" TEXT,
    "external_service_id" TEXT,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_webhook_at" TIMESTAMP(3),
    "last_synced_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deploy_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployments" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "connection_id" TEXT,
    "provider" "DeployProvider" NOT NULL,
    "external_deploy_id" TEXT NOT NULL,
    "service_name" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'production',
    "status" "DeployStatus" NOT NULL DEFAULT 'BUILDING',
    "commit_sha" TEXT,
    "commit_message" TEXT,
    "commit_author" TEXT,
    "branch" TEXT,
    "deploy_url" TEXT,
    "metadata" JSONB,
    "deployed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deployments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_github_id_key" ON "users"("github_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_slug_key" ON "projects"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "github_installations_installation_id_key" ON "github_installations"("installation_id");

-- CreateIndex
CREATE UNIQUE INDEX "slack_installations_team_id_key" ON "slack_installations"("team_id");

-- CreateIndex
CREATE UNIQUE INDEX "vercel_installations_configuration_id_key" ON "vercel_installations"("configuration_id");

-- CreateIndex
CREATE UNIQUE INDEX "render_installations_owner_id_key" ON "render_installations"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_key_hash_key" ON "api_keys"("key_hash");

-- CreateIndex
CREATE INDEX "incidents_project_id_service_name_status_idx" ON "incidents"("project_id", "service_name", "status");

-- CreateIndex
CREATE INDEX "incidents_github_issue_number_idx" ON "incidents"("github_issue_number");

-- CreateIndex
CREATE INDEX "incidents_suspect_deployment_id_idx" ON "incidents"("suspect_deployment_id");

-- CreateIndex
CREATE INDEX "notification_channels_project_id_is_enabled_idx" ON "notification_channels"("project_id", "is_enabled");

-- CreateIndex
CREATE INDEX "in_app_notifications_project_id_is_read_created_at_idx" ON "in_app_notifications"("project_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "incident_chat_messages_incident_id_created_at_idx" ON "incident_chat_messages"("incident_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "deploy_connections_webhook_public_id_key" ON "deploy_connections"("webhook_public_id");

-- CreateIndex
CREATE INDEX "deploy_connections_project_id_provider_idx" ON "deploy_connections"("project_id", "provider");

-- CreateIndex
CREATE INDEX "deployments_project_id_deployed_at_idx" ON "deployments"("project_id", "deployed_at");

-- CreateIndex
CREATE INDEX "deployments_project_id_service_name_deployed_at_idx" ON "deployments"("project_id", "service_name", "deployed_at");

-- CreateIndex
CREATE UNIQUE INDEX "deployments_project_id_provider_external_deploy_id_key" ON "deployments"("project_id", "provider", "external_deploy_id");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_github_installation_id_fkey" FOREIGN KEY ("github_installation_id") REFERENCES "github_installations"("installation_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_slack_installation_id_fkey" FOREIGN KEY ("slack_installation_id") REFERENCES "slack_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_vercel_installation_id_fkey" FOREIGN KEY ("vercel_installation_id") REFERENCES "vercel_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_render_installation_id_fkey" FOREIGN KEY ("render_installation_id") REFERENCES "render_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_suspect_deployment_id_fkey" FOREIGN KEY ("suspect_deployment_id") REFERENCES "deployments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_channels" ADD CONSTRAINT "notification_channels_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_chat_messages" ADD CONSTRAINT "incident_chat_messages_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_chat_messages" ADD CONSTRAINT "incident_chat_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deploy_connections" ADD CONSTRAINT "deploy_connections_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "deploy_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

