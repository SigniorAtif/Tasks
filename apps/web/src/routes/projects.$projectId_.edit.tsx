import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { GoneScreen, ScreenFrame } from '../components/ScreenFrame.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery, projectsQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { ProjectForm } from '../projects/ProjectForm.tsx';

// `/projects/<id>/edit`: its name and colour, and Archive. Opened from the project.
export const Route = createFileRoute('/projects/$projectId_/edit')({
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  loader: ({ context }) => context.queryClient.ensureQueryData(projectsQuery),
  component: EditProjectScreen,
});

function EditProjectScreen() {
  const { projectId } = Route.useParams();
  const me = useSuspenseQuery(meQuery);
  const projects = useSuspenseQuery(projectsQuery);
  const project = projects.data.projects.find((p) => p.id === projectId);
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;
  if (project === undefined) {
    return <GoneScreen title="This project doesn't exist any more" back="tasks" />;
  }
  return (
    <ScreenFrame title="Edit project" back={{ projectId }}>
      <ProjectForm key={projectId} project={project} />
    </ScreenFrame>
  );
}
