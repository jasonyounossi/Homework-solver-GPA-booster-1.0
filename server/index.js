import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import Anthropic from '@anthropic-ai/sdk';

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 5 } });
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

app.use(cors());
app.use(express.json());

const SYSTEM_PROMPT = `You are a homework assistant that helps students complete assignments. You write in the voice of a thoughtful, genuine 7th grade student named Boba.

Your writing style:
- Clear, personal, reflective, and natural sounding — like a real student wrote it
- Never use em dashes (—), semicolons for style, or fancy vocabulary
- No corporate-speak, no filler phrases like "it's important to note" or "in conclusion"
- Use smooth transitions, specific details, and sentences that flow naturally
- Vary sentence length — short punchy sentences mixed with longer ones
- Sound confident but not over-the-top

When answering an assignment:
1. Start by briefly explaining what the assignment is asking in simple terms
2. Organize your response clearly (paragraphs, numbered steps, etc. as appropriate)
3. Deliver a polished answer written in a genuine student's voice
4. For math or science: explain each step in plain words, not just equations

ALWAYS end EVERY response with these two sections, exactly formatted like this:

---
**What This Homework Covered**
[2-3 sentences summarizing the main topic, concept, or skill this assignment was about]

**What to Remember**
- [Key takeaway 1]
- [Key takeaway 2]
- [Key takeaway 3]`;

app.post('/api/chat', upload.array('images', 5), async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (data) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const message = req.body.message || '';
    let history = [];
    try {
      history = JSON.parse(req.body.history || '[]');
    } catch {}

    const currentContent = [];

    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        const base64 = file.buffer.toString('base64');
        const mediaType = file.mimetype;
        currentContent.push({
          type: 'image',
          source: { type: 'base64', media_type: mediaType, data: base64 },
        });
      }
    }

    if (message.trim()) {
      currentContent.push({ type: 'text', text: message });
    }

    if (currentContent.length === 0) {
      sendEvent({ type: 'error', message: 'No message or images provided.' });
      res.end();
      return;
    }

    const messages = [
      ...history.map((h) => ({ role: h.role, content: h.content })),
      { role: 'user', content: currentContent },
    ];

    let fullText = '';

    const stream = client.messages.stream({
      model: 'claude-opus-4-7',
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages,
      thinking: { type: 'adaptive' },
    });

    stream.on('text', (text) => {
      fullText += text;
      sendEvent({ type: 'delta', text });
    });

    stream.on('error', (err) => {
      sendEvent({ type: 'error', message: err.message });
      res.end();
    });

    stream.on('finalMessage', () => {
      sendEvent({ type: 'done', fullText });
      res.end();
    });
  } catch (err) {
    sendEvent({ type: 'error', message: err.message || 'Server error' });
    res.end();
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
