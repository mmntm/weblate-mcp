import { Injectable, Logger } from '@nestjs/common';
import { WeblateClientService } from '../weblate-client.service';
import { projectsLanguagesRetrieve, type Language } from '../../client';
import { bareListOf } from './results';

@Injectable()
export class WeblateLanguagesService {
  private readonly logger = new Logger(WeblateLanguagesService.name);

  constructor(private weblateClientService: WeblateClientService) {}

  async listLanguages(projectSlug: string): Promise<Language[]> {
    try {
      const client = this.weblateClientService.getClient();
      const response = await projectsLanguagesRetrieve({
        client,
        path: { slug: projectSlug }
      });

      return bareListOf<Language>(response.data);
    } catch (error) {
      this.logger.error(
        `Failed to list languages for project ${projectSlug}`,
        error,
      );
      throw new Error(`Failed to list languages: ${error.message}`);
    }
  }
} 