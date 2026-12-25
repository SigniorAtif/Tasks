import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { ScreenFrame } from '../components/ScreenFrame.tsx';
import { isUnauthenticated } from '../lib/api.ts';
import { meQuery } from '../lib/queries.ts';
import { requireSession } from '../lib/require-session.ts';
import { ProjectForm } from '../projects/ProjectForm.tsx';

// `/projects/new`: a name and a colour.
export const Route = createFileRoute('/projects/new')({
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  component: NewProjectScreen,
});

function NewProjectScreen() {
  const me = useSuspenseQuery(meQuery);
  if (isUnauthenticated(me.error)) return <Navigate to="/login" replace />;
  return (
    <ScreenFrame title="New project" back="tasks">
      <ProjectForm project={null} />
    </ScreenFrame>
  );
}
