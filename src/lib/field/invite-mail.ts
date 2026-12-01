export type InviteMail = { to: string; subject: string; body: string; link: string };

export const INVITE_FARM_ID = /^farm-[A-Za-z0-9-]{1,80}$/;

export function inviteLink(host: string, farmId: string): string {
  const site = host.trim() || "goldnuts.grok.me";
  return "https://" + site + "/?join=" + encodeURIComponent(farmId.trim());
}

export function inviterLabel(name: string | null | undefined): string {
  const clean = (name ?? "").trim().replace(/\r|\n/g, " ");
  if (!clean || clean === "Sign in" || clean === "Invited person") return "The farm owner";
  return clean;
}

export function inviteFarmLabel(name: string | null | undefined): string {
  const clean = (name ?? "").trim().replace(/\r|\n/g, " ");
  return clean || "the farm";
}

export function inviteMail(input: { to: string; inviter: string | null | undefined; farm: string | null | undefined; farmId: string; host: string }): InviteMail | null {
  const to = input.to.replace(/\s/g, "");
  if (!to.includes("@") || /[,;?&]/.test(to) || !INVITE_FARM_ID.test(input.farmId.trim())) return null;
  const subject = inviterLabel(input.inviter) + " invited you to " + inviteFarmLabel(input.farm);
  const link = inviteLink(input.host, input.farmId);
  const body = [subject, "", "Sign in with Google or X using this email to open it.", "", "Open " + inviteFarmLabel(input.farm), link].join("\n");
  return { to, subject, body, link };
}

export function gmailComposeUrl(mail: InviteMail): string {
  return "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(mail.to) + "&su=" + encodeURIComponent(mail.subject) + "&body=" + encodeURIComponent(mail.body);
}

export function mailtoUrl(mail: InviteMail): string {
  return "mailto:" + encodeURIComponent(mail.to).split("%40").join("@") + "?subject=" + encodeURIComponent(mail.subject) + "&body=" + encodeURIComponent(mail.body.split("\n").join("\r\n"));
}

export function inviteCopyText(mail: InviteMail): string {
  return mail.body;
}
