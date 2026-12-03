import { Suspense } from "react";
import { InvitationsServer } from "./invitations-server";

export default async function InvitationsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;

  return (
    <Suspense fallback={<p>Loading...</p>}>
      <InvitationsServer searchParams={params} />
    </Suspense>
  );
}