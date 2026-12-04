/** Helpers de email con Resend para turnos. */

export type AppointmentEmailPayload = {
  type: "confirmation" | "reminder" | "cancellation" | "reschedule";
  businessName: string;
  businessPhone?: string | null;
  notifyEmail?: string | null;
  clientName: string;
  clientEmail: string;
  serviceName: string;
  stationName?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  cancelUrl?: string | null;
  depositAmount?: number | null;
  /** Motivo de cancelación (solo type=cancellation). */
  reason?: string | null;
};

function formatDateEs(isoDate: string) {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function subjectFor(p: AppointmentEmailPayload) {
  if (p.type === "reminder") return `Recordatorio de turno · ${p.businessName}`;
  if (p.type === "cancellation") return `Turno cancelado · ${p.businessName}`;
  if (p.type === "reschedule") return `Turno reprogramado · ${p.businessName}`;
  return `Turno confirmado · ${p.businessName}`;
}

function htmlFor(p: AppointmentEmailPayload) {
  const start = String(p.startTime).slice(0, 5);
  const end = String(p.endTime).slice(0, 5);
  const day = formatDateEs(p.date);
  const title =
    p.type === "reminder"
      ? "Te recordamos tu turno"
      : p.type === "cancellation"
        ? "Tu turno fue cancelado"
        : p.type === "reschedule"
          ? "Tu turno fue reprogramado"
          : "¡Turno confirmado!";
  const intro =
    p.type === "reschedule"
      ? `Hola ${escapeHtml(p.clientName)}, te confirmamos el nuevo horario de tu turno:`
      : `Hola ${escapeHtml(p.clientName)},`;

  return `
  <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;color:#18181b;line-height:1.5">
    <h1 style="font-size:20px;margin:0 0 12px">${title}</h1>
    <p style="margin:0 0 16px;color:#52525b">${intro}</p>
    <table style="width:100%;border-collapse:collapse;background:#fafafa;border:1px solid #e4e4e7;border-radius:12px">
      <tr><td style="padding:10px 14px;color:#71717a">Local</td><td style="padding:10px 14px;font-weight:600;text-align:right">${escapeHtml(p.businessName)}</td></tr>
      <tr><td style="padding:10px 14px;color:#71717a">Servicio</td><td style="padding:10px 14px;font-weight:600;text-align:right">${escapeHtml(p.serviceName)}</td></tr>
      <tr><td style="padding:10px 14px;color:#71717a">Día</td><td style="padding:10px 14px;font-weight:600;text-align:right">${escapeHtml(day)}</td></tr>
      <tr><td style="padding:10px 14px;color:#71717a">Horario</td><td style="padding:10px 14px;font-weight:600;text-align:right">${start} – ${end} hs</td></tr>
      ${p.stationName ? `<tr><td style="padding:10px 14px;color:#71717a">Atiende</td><td style="padding:10px 14px;font-weight:600;text-align:right">${escapeHtml(p.stationName)}</td></tr>` : ""}
      ${p.depositAmount && p.depositAmount > 0 && p.type === "confirmation" ? `<tr><td style="padding:10px 14px;color:#71717a">Seña</td><td style="padding:10px 14px;font-weight:600;text-align:right">$${Number(p.depositAmount).toLocaleString("es-AR")}</td></tr>` : ""}
    </table>
    ${
      p.type === "cancellation" && p.reason
        ? `<p style="margin:16px 0 0;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;font-size:14px;color:#7f1d1d"><strong style="display:block;margin-bottom:4px">Motivo</strong>${escapeHtml(p.reason)}</p>`
        : ""
    }
    ${
      p.cancelUrl && p.type !== "cancellation"
        ? `<p style="margin:20px 0 8px"><a href="${escapeHtml(p.cancelUrl)}" style="display:inline-block;background:#fbbf24;color:#18181b;text-decoration:none;font-weight:700;padding:10px 16px;border-radius:10px">Gestionar reserva</a></p>
           <p style="font-size:12px;color:#71717a;margin:0">Podés cancelar o volver a reprogramar online hasta 2 horas antes.</p>`
        : ""
    }
    ${p.businessPhone ? `<p style="margin:16px 0 0;font-size:13px;color:#71717a">Consultas: ${escapeHtml(p.businessPhone)}</p>` : ""}
  </div>`;
}

function escapeHtml(value: string) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendWithResend(p: AppointmentEmailPayload) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM") || "Turnero <onboarding@resend.dev>";
  if (!apiKey) throw new Error("missing_resend_api_key");

  const to = [p.clientEmail];
  const payload: Record<string, unknown> = {
    from,
    to,
    subject: subjectFor(p),
    html: htmlFor(p),
  };

  // Copia al comercio si configuró notify_email
  if (p.notifyEmail && p.notifyEmail !== p.clientEmail) {
    payload.bcc = [p.notifyEmail];
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `resend_error_${res.status}`);
  }
  return data;
}

/** Carga el turno y arma el payload de email. */
export async function buildPayloadFromAppointment(
  admin: { from: (t: string) => any },
  appointmentId: string,
  type: AppointmentEmailPayload["type"],
  appUrl: string,
  options?: { reason?: string | null },
) {
  const { data, error } = await admin
    .from("appointments")
    .select(
      `id, client_name, client_email, date, start_time, end_time, cancel_token, booking_code, deposit_amount, status,
       email_confirmation_sent_at, email_reminder_sent_at,
       services(name), stations(name),
       tenants(business_name, phone, notify_email, timezone)`,
    )
    .eq("id", appointmentId)
    .single();

  if (error || !data) return null;
  if (!data.client_email) return null;

  const base = appUrl.replace(/\/$/, "");
  const cancelUrl = data.booking_code
    ? `${base}/gestionar/${String(data.booking_code).toUpperCase()}`
    : data.cancel_token
      ? `${base}/cancel/${data.cancel_token}`
      : null;

  const reason =
    type === "cancellation" && options?.reason
      ? String(options.reason).trim().slice(0, 500)
      : null;

  return {
    appointment: data,
    payload: {
      type,
      businessName: data.tenants?.business_name ?? "Comercio",
      businessPhone: data.tenants?.phone,
      notifyEmail: data.tenants?.notify_email,
      clientName: data.client_name,
      clientEmail: data.client_email,
      serviceName: data.services?.name ?? "Servicio",
      stationName: data.stations?.name,
      date: data.date,
      startTime: data.start_time,
      endTime: data.end_time,
      cancelUrl,
      depositAmount: data.deposit_amount,
      reason: reason || null,
    } satisfies AppointmentEmailPayload,
  };
}
