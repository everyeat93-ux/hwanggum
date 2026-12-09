// Vercel Serverless Function: Reservation Email (Naver SMTP / Resend) + Free Phone Push (ntfy / Telegram / Discord)
// All credentials are read exclusively from Vercel Environment Variables (never exposed in public GitHub repo).

const nodemailer = require('nodemailer');
const { allows } = require('../js/visit-date');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const name = String(body.name || '').trim().slice(0, 80);
    const phone = String(body.phone || '').trim().slice(0, 40);
    const date = String(body.date || '').trim().slice(0, 30);
    const time = String(body.time || '').trim().slice(0, 40);
    const category = String(body.category || '').trim().slice(0, 120);
    const memo = String(body.memo || '').trim().slice(0, 500);
    const source = String(body.source || '홈페이지 예약').trim().slice(0, 60);

    if (!name || !phone || !date || !time) {
      return res.status(400).json({ ok: false, error: 'Missing required fields' });
    }

    if (!allows(date)) {
      return res.status(400).json({ ok: false, code: 'INVALID_VISIT_DATE' });
    }

    const cleanTel = phone.replace(/[^0-9+]/g, '');
    const title = `[황금모피] 공장 방문 예약 - ${name}님 (${date} ${time})`;
    const lines = [
      `성함: ${name}`,
      `연락처: ${phone}`,
      `방문일시: ${date} (${time})`,
      `관심품목: ${category || '미선택'}`
    ];
    if (memo) {
      lines.push(`요청사항: ${memo}`);
    }
    lines.push(`접수경로: ${source}`);
    const message = lines.join('\n');

    const htmlEmail = `
      <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e6dfd5; border-radius: 6px; overflow: hidden;">
        <div style="background: #141414; color: #f4efe6; padding: 20px 24px;">
          <div style="font-size: 12px; letter-spacing: 2px; color: #c5a880;">HWANG GEUM · 동대문 수제 모피 아틀리에</div>
          <h2 style="margin: 8px 0 0; font-size: 18px; font-weight: 600;">공장 방문 피팅 예약이 접수되었습니다</h2>
        </div>
        <div style="padding: 24px; background: #ffffff;">
          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr><td style="padding: 10px 8px; border-bottom: 1px solid #eee; color: #666; width: 110px;">고객 성함</td><td style="padding: 10px 8px; border-bottom: 1px solid #eee; font-weight: 600;">${escapeHtml(name)}</td></tr>
            <tr><td style="padding: 10px 8px; border-bottom: 1px solid #eee; color: #666;">연락처</td><td style="padding: 10px 8px; border-bottom: 1px solid #eee; font-weight: 600;"><a href="tel:${escapeHtml(cleanTel)}" style="color: #141414;">${escapeHtml(phone)}</a></td></tr>
            <tr><td style="padding: 10px 8px; border-bottom: 1px solid #eee; color: #666;">방문 희망일시</td><td style="padding: 10px 8px; border-bottom: 1px solid #eee; font-weight: 600; color: #8c6a35;">${escapeHtml(date)} / ${escapeHtml(time)}</td></tr>
            <tr><td style="padding: 10px 8px; border-bottom: 1px solid #eee; color: #666;">관심 품목</td><td style="padding: 10px 8px; border-bottom: 1px solid #eee;">${escapeHtml(category || '미선택')}</td></tr>
            <tr><td style="padding: 10px 8px; border-bottom: 1px solid #eee; color: #666;">추가 요청사항</td><td style="padding: 10px 8px; border-bottom: 1px solid #eee;">${escapeHtml(memo || '(없음)')}</td></tr>
            <tr><td style="padding: 10px 8px; color: #666;">접수 경로</td><td style="padding: 10px 8px; color: #888;">${escapeHtml(source)}</td></tr>
          </table>
        </div>
      </div>
    `;

    const tasks = [];
    const channelNames = [];

    // 1. ntfy.sh Push Notification (100% Free, iOS & Android app)
    // Vercel Env Var: NTFY_TOPIC (e.g. goldfur-visit-0209)
    const ntfyTopic = (process.env.NTFY_TOPIC || '').trim();
    if (ntfyTopic) {
      const ntfyServer = (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '');
      const ntfyPayload = {
        topic: ntfyTopic,
        title: `[황금모피] 공장 방문 예약 - ${name}님`,
        message,
        priority: 4,
        tags: ['calendar', 'telephone_receiver']
      };
      if (cleanTel) {
        ntfyPayload.actions = [
          {
            action: 'view',
            label: '고객 전화걸기',
            url: `tel:${cleanTel}`
          }
        ];
      }

      channelNames.push('ntfy');
      tasks.push(
        fetch(ntfyServer, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(ntfyPayload)
        }).then(async (r) => {
          if (!r.ok) {
            const text = await r.text().catch(() => '');
            throw new Error(`ntfy HTTP ${r.status}: ${text}`);
          }
          return 'ntfy';
        })
      );
    }

    // 2. Direct Naver Mail SMTP (100% Free, ultra-reliable, zero third-party outage risk)
    // Vercel Env Vars: NAVER_EMAIL (goldfur_kr@naver.com), NAVER_PASSWORD (password or Naver app password)
    // Optional: RESERVE_TO_EMAIL (defaults to NAVER_EMAIL)
    const naverEmail = (process.env.NAVER_EMAIL || '').trim();
    const naverPassword = (process.env.NAVER_PASSWORD || '').trim();
    if (naverEmail && naverPassword) {
      const toEmail = (process.env.RESERVE_TO_EMAIL || naverEmail).trim();
      const transporter = nodemailer.createTransport({
        host: 'smtp.naver.com',
        port: 465,
        secure: true,
        auth: {
          user: naverEmail,
          pass: naverPassword
        }
      });

      channelNames.push('naver_smtp');
      tasks.push(
        transporter.sendMail({
          from: `"황금모피 예약알림" <${naverEmail}>`,
          to: toEmail,
          subject: title,
          text: message,
          html: htmlEmail
        }).then(() => 'naver_smtp')
      );
    }

    // 3. Resend Email API (Optional, Free 3,000/month)
    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    if (resendKey) {
      const toEmail = (process.env.RESERVE_TO_EMAIL || 'goldfur_kr@naver.com').trim();
      const fromEmail = (process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev').trim();
      channelNames.push('resend');
      tasks.push(
        fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${resendKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [toEmail],
            subject: title,
            html: htmlEmail,
            text: message
          })
        }).then(async (r) => {
          if (!r.ok) {
            const text = await r.text().catch(() => '');
            throw new Error(`resend HTTP ${r.status}: ${text}`);
          }
          return 'resend';
        })
      );
    }

    // 4. Telegram Bot Notification (Optional, 100% Free)
    const tgToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const tgChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
    if (tgToken && tgChatId) {
      channelNames.push('telegram');
      tasks.push(
        fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: tgChatId,
            text: `✦ ${title}\n\n${message}`
          })
        }).then(async (r) => {
          if (!r.ok) {
            const text = await r.text().catch(() => '');
            throw new Error(`telegram HTTP ${r.status}: ${text}`);
          }
          return 'telegram';
        })
      );
    }

    // 5. Discord Webhook Notification (Optional, 100% Free)
    const discordUrl = (process.env.DISCORD_WEBHOOK_URL || '').trim();
    if (discordUrl) {
      channelNames.push('discord');
      tasks.push(
        fetch(discordUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: `**✦ ${title}**\n\`\`\`\n${message}\n\`\`\``
          })
        }).then(async (r) => {
          if (!r.ok) {
            const text = await r.text().catch(() => '');
            throw new Error(`discord HTTP ${r.status}: ${text}`);
          }
          return 'discord';
        })
      );
    }

    if (tasks.length === 0) {
      return res.status(200).json({
        ok: true,
        configured: false,
        emailSent: false,
        sent: []
      });
    }

    const results = await Promise.allSettled(tasks);
    const sent = [];
    const errors = [];

    results.forEach((result, idx) => {
      if (result.status === 'fulfilled') {
        sent.push(result.value);
      } else {
        errors.push({ channel: channelNames[idx], reason: String(result.reason) });
      }
    });

    const emailSent = sent.includes('naver_smtp') || sent.includes('resend');

    return res.status(200).json({
      ok: sent.length > 0,
      configured: true,
      emailSent,
      sent,
      errors
    });
  } catch (err) {
    console.error('Reservation notify error:', err);
    return res.status(500).json({ ok: false, error: 'Internal server error' });
  }
};
