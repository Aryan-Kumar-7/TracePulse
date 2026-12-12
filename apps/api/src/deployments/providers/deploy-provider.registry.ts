import { Injectable, Logger } from '@nestjs/common';
import { DeployProvider } from '@prisma/client';
import { DeployProviderAdapter } from './deploy-provider.adapter';

/**
 * Registry mapping `DeployProvider` enum values to their concrete `DeployProviderAdapter`
 * implementations, matching the provider registry pattern in `NotificationEngineService`.
 */
@Injectable()
export class DeployProviderRegistry {
  private readonly logger = new Logger(DeployProviderRegistry.name);
  private readonly adapters = new Map<DeployProvider, DeployProviderAdapter>();

  register(adapter: DeployProviderAdapter): void {
    this.adapters.set(adapter.provider, adapter);
    this.logger.log(`Registered deployment provider adapter: ${adapter.provider}`);
  }

  get(provider: DeployProvider): DeployProviderAdapter | undefined {
    return this.adapters.get(provider);
  }

  getOrThrow(provider: DeployProvider): DeployProviderAdapter {
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      throw new Error(`No deployment adapter registered for provider ${provider}.`);
    }
    return adapter;
  }

  getSyncableProviders(): DeployProvider[] {
    return Array.from(this.adapters.values())
      .filter((adapter) => adapter.supportsApiSync)
      .map((adapter) => adapter.provider);
  }
}
