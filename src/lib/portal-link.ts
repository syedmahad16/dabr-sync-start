import { toast } from "sonner";

export function portalUrl(projectId: string) {
  return `${window.location.origin}/portal/${projectId}`;
}

export function copyPortalLink(projectId: string) {
  const url = portalUrl(projectId);
  navigator.clipboard
    .writeText(url)
    .then(() => toast.success("Client portal link copied"))
    .catch(() => toast.error(`Couldn't copy. Link: ${url}`));
}
