// Making and changing projects. Like tasks, these need a connection (D-048).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type CreateProject, type Project, paths, type UpdateProject } from '@tasks/core';
import { apiSend } from '../lib/api.ts';
import { projectsQuery } from '../lib/queries.ts';

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProject) => apiSend<Project>('POST', paths.projects, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectsQuery.queryKey }),
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: UpdateProject }) =>
      apiSend<Project>('PATCH', `${paths.projects}/${id}`, changes),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectsQuery.queryKey }),
  });
}
