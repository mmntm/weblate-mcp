import { Injectable, Logger } from '@nestjs/common';
import { WeblateClientService } from '../weblate-client.service';
import { projectsList, projectsRetrieve, type Project } from '../../client';
import { resultsOf } from './results';

@Injectable()
export class WeblateProjectsService {
  private readonly logger = new Logger(WeblateProjectsService.name);

  constructor(private weblateClientService: WeblateClientService) {}

  async listProjects(): Promise<Project[]> {
    try {
      const client = this.weblateClientService.getClient();
      const response = await projectsList({ client });

      return resultsOf<Project>(response.data);
    } catch (error) {
      this.logger.error('Failed to list projects', error);
      throw new Error(`Failed to list projects: ${error.message}`);
    }
  }

  async getProject(projectSlug: string): Promise<Project> {
    try {
      const client = this.weblateClientService.getClient();
      const response = await projectsRetrieve({ 
        client,
        path: { slug: projectSlug }
      });
      return response.data;
    } catch (error) {
      this.logger.error(`Failed to get project ${projectSlug}`, error);
      throw new Error(`Failed to get project ${projectSlug}: ${error.message}`);
    }
  }
} 