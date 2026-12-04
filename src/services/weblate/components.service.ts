import { Injectable, Logger } from '@nestjs/common';
import { WeblateClientService } from '../weblate-client.service';
import { projectsComponentsRetrieve, type Component } from '../../client';
import { resultsOf } from './results';

@Injectable()
export class WeblateComponentsService {
  private readonly logger = new Logger(WeblateComponentsService.name);

  constructor(private weblateClientService: WeblateClientService) {}

  async listComponents(projectSlug: string): Promise<Component[]> {
    try {
      const client = this.weblateClientService.getClient();
      const response = await projectsComponentsRetrieve({
        client,
        path: { slug: projectSlug }
      });

      return resultsOf<Component>(response.data);
    } catch (error) {
      this.logger.error(
        `Failed to list components for project ${projectSlug}`,
        error,
      );
      throw new Error(`Failed to list components: ${error.message}`);
    }
  }
} 