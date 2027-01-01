// Admin grup ala WhatsApp: pembuat selalu admin; anggota lain bisa dijadikan admin (field `admins` di dokumen grup).
export const isGroupAdmin = (g: { createdBy?: string; admins?: string[] } | null | undefined, uid?: string | null): boolean =>
  !!g && !!uid && (g.createdBy === uid || (Array.isArray(g.admins) && g.admins.includes(uid)));
