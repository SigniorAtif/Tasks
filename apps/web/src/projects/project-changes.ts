// Making and changing projects. Like tasks, these need a connection (D-048).

import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  type CreateProject,
  type Project,
  type ProjectList,
  paths,
  type UpdateProject,
} from '@tasks/core';
import { apiSend } from '../lib/api.ts';
import { projectsQuery } from '../lib/queries.ts';

/**
 * Puts the server's answer in the saved list at once. The next screen is the project itself,
 * and it would say "doesn't exist any more" while it waited for the list to come again.
 */
export function putProject(queryClient: QueryClient, saved: Project): void {
  queryClient.setQueryData<ProjectList>(projectsQuery.queryKey, (list) => {
    if (list === undefined) return undefined;
    const known = list.projects.some(({ id }) => id === saved.id);
    return {
      projects: known
        ? list.projects.map((project) => (project.id === saved.id ? saved : project))
        : [...list.projects, saved],
    };
  });
  void queryClient.invalidateQueries({ queryKey: projectsQuery.queryKey });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProject) => apiSend<Project>('POST', paths.projects, input),
    onSuccess: (project) => putProject(queryClient, project),
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: UpdateProject }) =>
      apiSend<Project>('PATCH', `${paths.projects}/${id}`, changes),
    onSuccess: (project) => putProject(queryClient, project),
  });
}
