// Vercel Serverless Function: Free Phone Push Notifications for Factory Visit Reservations
// Supports: ntfy.sh (Recommended, 100% Free), Telegram Bot (Free), Discord Webhook (Free)
// Configure via Vercel Environment Variables (keeps secrets completely out of public GitHub repo)

module.exports = async function handler(req, res) {
  // CORS headers for goldfur.co.kr / www.goldfur.co.kr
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

    const cleanTel = phone.replace(/[^0-9+]/g, '');
    const title = `[황금모피] 공장 방문 예약 - ${name}님`;
    const lines = [
      `성함: ${name}`,
      `연락처: ${phone}`,
      `방문일시: ${date} (${time})`,
      `관심품목: ${category || '미선택'}`,
    ];
    if (memo) {
      lines.push(`요청사항: ${memo}`);
    }
    lines.push(`접수경로: ${source}`);
    const message = lines.join('\n');

    const tasks = [];
    const channelNames = [];

    // 1. ntfy.sh Push Notification (100% Free, iOS & Android app, no signup needed)
    // Set NTFY_TOPIC in Vercel Environment Variables (e.g. goldfur-reserve-secret123)
    const ntfyTopic = (process.env.NTFY_TOPIC || '').trim();
    if (ntfyTopic) {
      const ntfyServer = (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '');
      const ntfyPayload = {
        topic: ntfyTopic,
        title,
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

    // 2. Telegram Bot Notification (Optional, 100% Free)
    // Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Vercel Environment Variables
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

    // 3. Discord Webhook Notification (Optional, 100% Free)
    // Set DISCORD_WEBHOOK_URL in Vercel Environment Variables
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

    return res.status(200).json({
      ok: sent.length > 0,
      configured: true,
      sent,
      errors
    });
  } catch (err) {
    console.error('Reservation notify error:', err);
    return res.status(500).json({ ok: false, error: 'Internal server error' });
  }
};
