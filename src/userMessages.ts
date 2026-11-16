/** Converts operational errors to messages suitable for the interface. */
export function userError(error: unknown, fallback = 'No se pudo completar la operación. Inténtalo nuevamente.'): string {
 const detail = error && typeof error === 'object' ? error as {code?: string; message?: string} : null;
 const message = (detail?.message || (typeof error === 'string' ? error : '')).trim();
 const code = detail?.code || '';

 if (code === '42501' || code === '403' || /(?:permission denied|row.level security|\brls\b|not authorized|unauthorized|forbidden|acceso denegado|acceso administrativo revocado|sin permisos|no tienes permiso|no tiene permiso|solo un administrador activo)/i.test(message))
  return 'Tu perfil no tiene autorización para realizar esta operación';
 if (/(?:session expired|token expired|jwt expired|invalid jwt|sesión caducad)/i.test(message))
  return 'Tu sesión ha caducado. Vuelve a iniciar sesión.';
 if (/(?:failed to fetch|networkerror|network request failed|fetch failed|timeout|timed out|econn|sin conexión|connection refused|service unavailable)/i.test(message) || ['502','503','504'].includes(code))
  return 'No se pudo establecer conexión. Comprueba tu conexión e inténtalo nuevamente.';
 if (['23505','23514','23502','22P02','22007','22008'].includes(code))
  return 'Revisa los datos ingresados e inténtalo nuevamente.';
 if (['PGRST202','PGRST205','42883','42703','42P01'].includes(code) || /(?:\bmigraci[oó]n\b|aún no está activad[oa] en Supabase)/i.test(message))
  return 'Esta función aún no está disponible. Comunícate con el administrador.';
 if (/^No se pudo confirmar el guardado\.?$/i.test(message)) return fallback;
 if (!message || /(?:supabase|google drive|postgres|cloudflare|\bapi\b|\brpc\b|endpoint|backend|frontend|token|\bjwt\b|\bsql\b|\brls\b|\bpgrst\w*\b|\brest\b|\bschema\b|\brelation\b|\bcolumn\b|\btable\b|\bfunction\b|\bconstraint\b|\bduplicate key\b|\bnot found\b|\bviolates\b|\bsyntax\b|\buuid\b|\bdatabase\b|\bservidor\b|https?:\/\/|\b[a-z]+(?:_[a-z]+){2,}\b)/i.test(message))
  return fallback;
 return message;
}
