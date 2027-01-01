import React, { useEffect } from 'react';
import { Footer } from './Footer';

interface LegalProps {
  type: 'about' | 'privacy' | 'terms' | 'contact';
  onBack: () => void;
  onNavigate: (page: string) => void;
}

// Satu bagian = judul + paragraf + daftar (semua opsional).
interface Section {
  h?: string;
  p?: string[];
  ul?: string[];
  after?: string[];
}

interface PageDoc {
  title: string;
  intro?: string;
  updated?: string;
  sections: Section[];
}

const CONTACT_EMAIL = 'team@cylenai.com';
const SUPPORT_EMAIL = 'support@cylenai.com';
const MEDIA_EMAIL = 'media@cylenai.com';
const FOUNDER_EMAIL = 'founder@cylenai.com';
const UPDATED = 'December 29, 2026';

const ABOUT: PageDoc = {
  title: 'About Us',
  intro:
    'Cylen is a unified AI workspace built by TelierNews in Cirebon, Indonesia. Our goal is simple: give everyone access to the best AI tools in one clean place, at a price that makes sense.',
  sections: [
    {
      h: 'Who we are',
      p: [
        'Cylen is developed by TelierNews, a technology and media company founded by Muhamad Rivaldy and based in Cirebon, West Java, Indonesia. Cylen began as a practical answer to a problem we felt ourselves: good AI is spread across too many apps, tabs and subscriptions.',
        'We build Cylen as an independent product with its own identity. It is not a wrapper around a single model. It is a workspace that brings several frontier AI models together and decides which one fits the job.',
      ],
    },
    {
      h: 'What you can do with Cylen',
      ul: [
        'Chat with AI that can think step by step, search the web and cite sources, read your files, and remember your preferences.',
        'Create finished documents: reports, Word-style documents, spreadsheets, slide decks, PDFs and ZIP packages, designed for the topic instead of filled into a fixed template.',
        'Generate and edit images, and create short videos.',
        'Talk to Cylen with voice conversations.',
        'Write, debug and explain code in any language, and plan the architecture of a project.',
        'Work together in AI Groups: invite friends or teammates and use AI in the same shared conversation.',
        'Schedule tasks and reminders so Cylen works for you at the time you choose, and send you a notification when it is done.',
        'Connect your own apps so the Cylen agent can help with real tasks such as email and calendars, only after you allow it.',
        'Keep everything organized in a personal library, with storage you can see on your own account.',
      ],
    },
    {
      h: 'Why we built it',
      p: [
        'Creators, developers, students and small teams should not need five subscriptions to get good AI. They also should not be locked out because a service is priced for a different market. Cylen is priced in Indonesian rupiah, with a free plan that refreshes every day and paid plans you pay for one period at a time.',
      ],
    },
    {
      h: 'Our principles',
      ul: [
        'Your data stays yours. We do not sell your conversations or personal data to advertisers.',
        'Simple, honest pricing. Paid plans are one payment per period. They never renew automatically, so nothing is charged behind your back.',
        'AI can make mistakes. We tell you so, and we build features such as sources and step-by-step reasoning so you can check the work.',
        'Respect for your time. If something fails, you should see a clear message in plain language, not a technical error.',
      ],
    },
    {
      h: 'Where we are going',
      p: [
        'Cylen is still growing. We keep adding models, tools and languages, and we improve speed and reliability every week. Follow @cylenai on Instagram or read our Latest News for updates, and write to us if there is something you want Cylen to do.',
      ],
    },
  ],
};

const PRIVACY: PageDoc = {
  title: 'Privacy Policy',
  updated: UPDATED,
  intro:
    'This policy explains what information Cylen collects, why we collect it, who we share it with, and the choices you have. We have tried to write it in plain language. If something is unclear, email us.',
  sections: [
    {
      h: '1. Who we are',
      p: [
        'Cylen is operated by TelierNews, Cirebon, Indonesia ("TelierNews", "we", "us"). For privacy questions or requests, contact ' + SUPPORT_EMAIL + '.',
      ],
    },
    {
      h: '2. Information we collect',
      p: ['We collect only what we need to run the service:'],
      ul: [
        'Account information. When you sign in with Google, we receive your email address, name and profile picture. We use these to create and secure your account.',
        'Content you create. Your messages, files, images and documents you upload or generate, your chat history, library, projects, AI Groups, scheduled tasks, and the preferences and memory you set in Cylen.',
        'Voice. If you use a voice feature, audio from your microphone is processed to turn your speech into text and to speak the answer. The microphone is used only when you start a voice session and allow access in your browser or device.',
        'Subscription and payment records. Your plan, billing period, expiry time, invoice number, amount and payment status. Payments are handled by our payment provider (see section 4). We do not receive or store your card number, bank login or e-wallet PIN.',
        'Usage information. Basic usage records such as how many requests you make and the cost of AI usage on your account. We use them to apply your plan allowance, prevent abuse, fix problems and understand which features people need.',
        'Device and notification data. If you turn on notifications, we store a push notification token for your device so we can send you reminders, finished tasks and plan notices. We also store basic technical data such as browser type and error logs.',
        'Information you send us. Messages you send to our support email and any information inside them.',
      ],
    },
    {
      h: '3. How we use your information',
      ul: [
        'To provide Cylen: answer your prompts, create your documents, images and videos, run your scheduled tasks and sync your data across your devices.',
        'To manage your account, plan and payments, and to tell you when your plan is about to end or has ended.',
        'To keep the service safe: detect abuse, enforce usage allowances and protect accounts.',
        'To improve Cylen: fix bugs, measure performance and decide what to build next.',
        'To communicate with you about the service, such as support replies and important notices.',
      ],
      after: ['We do not sell your personal data or your conversations. We do not show advertising in Cylen, and we do not use advertising trackers.'],
    },
    {
      h: '4. Who we share information with',
      p: [
        'We use trusted service providers to run Cylen. They process data on our behalf and only for the purpose of providing their service:',
      ],
      ul: [
        'AI model providers. Your prompts, attachments and the context needed to answer are sent to AI models to generate a response. We reach these models through our AI infrastructure partner, Runware, which routes the request to the selected model provider.',
        'Google (Firebase). Sign-in, our database, and push notifications run on Google Firebase and Google Cloud.',
        'Vercel. Hosts the Cylen website and our servers.',
        'DOKU. Processes payments. DOKU receives the information needed to complete your payment and tells us whether it succeeded.',
        'Connected apps (optional). If you connect an app such as email or a calendar, the connection is handled by our integration partner, Composio, and the app you choose. Cylen acts on those apps only for the tasks you ask for.',
        'Other people in AI Groups. Messages and files you post in a group are visible to the members of that group.',
        'Legal and safety. We may disclose information if the law requires it, or to protect the rights, safety and security of our users, the public or Cylen.',
      ],
      after: [
        'Because AI providers process your prompts, please do not enter highly sensitive information, such as bank passwords, ID numbers or medical records, unless you are comfortable with it being processed by these providers.',
      ],
    },
    {
      h: '5. Where your data is processed',
      p: [
        'Cylen runs on global cloud infrastructure. Your information may be processed and stored on servers outside Indonesia. We choose providers that apply appropriate security measures, and we handle personal data in line with applicable law, including Indonesia\'s Personal Data Protection Law (Law No. 27 of 2022).',
      ],
    },
    {
      h: '6. How long we keep your information',
      p: [
        'We keep your content for as long as your account exists, so your history and library are there when you come back. You can delete a single chat, a group you created, or all of your history from within the app. You can also delete your account, which removes your account and its data.',
        'We may keep limited records longer when required, for example payment and invoice records for accounting and dispute handling, and security logs for abuse prevention.',
      ],
    },
    {
      h: '7. Your choices and rights',
      ul: [
        'Access and correct the information in your account from within the app.',
        'Delete chats, your history or your whole account from within the app.',
        'Turn off notifications at any time in the app or in your device settings.',
        'Disconnect any connected app at any time.',
        'Ask us for a copy of your personal data, for a correction, or for deletion, and withdraw consent where we rely on it, by emailing ' + SUPPORT_EMAIL + '. We will answer as soon as we can.',
      ],
    },
    {
      h: '8. Security',
      p: [
        'We use industry-standard protections, including encrypted connections (HTTPS), access rules on our database so that your private data is readable only by you, and limited access for our team. No service can promise perfect security, so please use a strong Google account password and enable two-step verification on your Google account.',
      ],
    },
    {
      h: '9. Cookies and local storage',
      p: [
        'Cylen uses your browser\'s storage and a service worker to keep you signed in, remember your settings (such as theme and language), speed up loading and support notifications. We do not use advertising cookies. You can clear this storage in your browser settings, but you may need to sign in again.',
      ],
    },
    {
      h: '10. Children',
      p: [
        'Cylen is not intended for children under 13. If you are under the age of majority in your country, please use Cylen together with a parent or guardian. If you believe a child has given us personal data, contact us and we will delete it.',
      ],
    },
    {
      h: '11. Changes to this policy',
      p: [
        'We may update this policy as Cylen changes. When we make an important change, we will update the date at the top of this page and, where appropriate, tell you in the app.',
      ],
    },
    {
      h: '12. Contact',
      p: ['Questions, requests about privacy, or account and payment problems: ' + SUPPORT_EMAIL + '.'],
    },
  ],
};

const TERMS: PageDoc = {
  title: 'Terms of Service',
  updated: UPDATED,
  intro:
    'These terms are the agreement between you and TelierNews for using Cylen. Please read them. By creating an account or using Cylen, you agree to them.',
  sections: [
    {
      h: '1. Using Cylen',
      p: [
        'You must be at least 13 years old, and old enough under your local law to enter this agreement, or have a parent or guardian\'s permission. You sign in with a Google account and you are responsible for keeping it secure and for everything done through your Cylen account.',
      ],
    },
    {
      h: '2. The service',
      p: [
        'Cylen is an AI workspace that includes chat, document creation, image and video generation, voice conversations, coding help, AI Groups, scheduled tasks and optional connected apps. Cylen keeps evolving. We may add, change or remove features, models and limits, and we will try to give notice of changes that matter.',
      ],
    },
    {
      h: '3. AI output',
      p: [
        'Answers, documents, code, images and other output are generated by AI. They can be wrong, incomplete, out of date or similar to other output. Cylen is not a doctor, lawyer, financial advisor or any other licensed professional, and its output is not professional advice. You are responsible for checking the output and for how you use it, especially before you rely on it for decisions about health, money, law or safety, or before you run code.',
      ],
    },
    {
      h: '4. Your content',
      p: [
        'You keep ownership of the content you put into Cylen and, as far as the law and the AI providers allow, the output you create with it. You give us permission to store, process and display your content, and to send it to our service providers, only as needed to run the service for you.',
        'You confirm that you have the right to use the content you upload, and that it does not break the law or the rights of others.',
      ],
    },
    {
      h: '5. Acceptable use',
      p: ['You agree not to use Cylen to:'],
      ul: [
        'break the law, or help others to do so;',
        'create or share sexual content involving minors, content that promotes violence or hatred, harassment, fraud, scams or impersonation;',
        'create malware, attack or probe systems you do not own, or access accounts or data that are not yours;',
        'violate intellectual property, privacy or other rights of others;',
        'get around usage allowances, plan limits or security, or use bots or scripts to overload Cylen;',
        'resell or share your account, or resell access to Cylen, without our written permission.',
      ],
      after: ['We may refuse a request, remove content, or limit or suspend an account that breaks these rules or puts others or the service at risk.'],
    },
    {
      h: '6. Plans and payments',
      ul: [
        'Free plan. Every account gets a fresh free usage allowance each day. It resets at 00:00 Western Indonesia Time (WIB). Unused allowance does not carry over to the next day.',
        'Paid plans. Lite, Plus and Pro are available for a weekly or a monthly period. Prices are shown in Indonesian rupiah on the Pricing page and at checkout.',
        'One payment per period. Paid plans do not renew automatically. We never charge you again unless you choose to pay again. When you want to continue, renew from the app.',
        'Activation. Your plan starts once the payment is confirmed by our payment provider, DOKU, which normally takes a few seconds. Your period runs from activation.',
        'Usage allowance. Each paid plan includes a usage allowance for the period. If you use it up before the period ends, Cylen falls back to the free daily allowance until it resets, and you can renew or upgrade to continue.',
        'When a plan ends. Your account returns to the Free plan. Your chats, documents and library are kept. We send a notice before your plan ends and after it has ended.',
        'Discounts. Offers such as a first-month discount apply as described when you check out.',
        'Refunds. Paid plans are digital services that start immediately, so payments are generally not refundable once the plan is active. If you were charged but your plan did not activate, or you were charged twice, contact ' + SUPPORT_EMAIL + ' with your invoice number and we will fix it or refund you.',
        'Prices can change. A price change never affects a period you have already paid for.',
      ],
    },
    {
      h: '7. AI Groups',
      p: [
        'Content you post in an AI Group is visible to the group\'s members. When you ask the AI to respond in a group, that AI usage counts toward your own allowance. Group owners are responsible for who they invite and for what is shared in their group.',
      ],
    },
    {
      h: '8. Connected apps and automation',
      p: [
        'If you connect an app or schedule a task, you allow Cylen to act on that app or at that time for the work you requested. You can disconnect an app or turn off a task at any time. Review actions that send messages or change data before you approve them, because you are responsible for them.',
      ],
    },
    {
      h: '9. Our rights',
      p: [
        'Cylen, its name, logo, design and software belong to TelierNews or its licensors. These terms do not give you any right to them except to use the service as described here.',
      ],
    },
    {
      h: '10. Availability',
      p: [
        'We work to keep Cylen available, but we cannot guarantee uninterrupted service. AI providers, networks or maintenance can cause downtime or slower responses. Features and limits depend on the AI models available at the time.',
      ],
    },
    {
      h: '11. Suspension and ending your account',
      p: [
        'You can stop using Cylen and delete your account at any time from the app. We may suspend or end an account that breaks these terms or the law, or that puts the service at risk.',
      ],
    },
    {
      h: '12. Disclaimer and limit of liability',
      p: [
        'Cylen is provided "as is" and "as available". To the fullest extent allowed by law, TelierNews is not liable for indirect or consequential losses, lost profits, lost data or damages caused by AI output, code or content you chose to use. Our total liability for any claim relating to the service is limited to the amount you paid us in the 3 months before the claim. Nothing in these terms limits liability that cannot be limited under applicable law.',
      ],
    },
    {
      h: '13. Changes to these terms',
      p: [
        'We may update these terms. If a change is important, we will update the date at the top of this page and tell you in the app. If you keep using Cylen after a change, you accept the updated terms.',
      ],
    },
    {
      h: '14. Governing law',
      p: [
        'These terms are governed by the laws of the Republic of Indonesia. If we have a disagreement, we will first try to resolve it in good faith by talking to each other.',
      ],
    },
    {
      h: '15. Contact',
      p: ['Questions about these terms, or account and payment problems: ' + SUPPORT_EMAIL + '.'],
    },
  ],
};

const CONTACT: PageDoc = {
  title: 'Contact Us',
  intro:
    'Have a question, a problem with your plan, a partnership idea or feedback? Write to us. Tell us what happened in your own words and we will take it from there.',
  sections: [],
};

const DOCS: Record<'about' | 'privacy' | 'terms', PageDoc> = { about: ABOUT, privacy: PRIVACY, terms: TERMS };

const card: React.CSSProperties = { background: '#0a0a0a', padding: '24px', borderRadius: '16px', border: '1px solid rgba(255,255,255,0.05)', marginBottom: '16px' };
const cardTitle: React.CSSProperties = { color: '#fff', fontWeight: 500, marginBottom: '6px' };
const cardText: React.CSSProperties = { color: '#999', fontSize: '14px', lineHeight: 1.6, marginBottom: '10px' };
const mail: React.CSSProperties = { color: '#4CAF50', textDecoration: 'none', fontSize: '15px' };

const ContactBody: React.FC = () => (
  <>
    <div style={card}>
      <div style={cardTitle}>Support, account and payments</div>
      <div style={cardText}>Problems signing in, a bug, a payment that did not activate your plan, privacy and data requests, or a request to delete your account.</div>
      <a href={`mailto:${SUPPORT_EMAIL}`} style={mail}>{SUPPORT_EMAIL}</a>
    </div>

    <div style={card}>
      <div style={cardTitle}>Team and partnerships</div>
      <div style={cardText}>General questions, partnership proposals, and ideas for working with the Cylen team.</div>
      <a href={`mailto:${CONTACT_EMAIL}`} style={mail}>{CONTACT_EMAIL}</a>
    </div>

    <div style={card}>
      <div style={cardTitle}>Press and media</div>
      <div style={cardText}>Interviews, press questions and media requests.</div>
      <a href={`mailto:${MEDIA_EMAIL}`} style={mail}>{MEDIA_EMAIL}</a>
    </div>

    <div style={card}>
      <div style={cardTitle}>Founder</div>
      <div style={cardText}>Write directly to the founder for investment, major collaborations, or feedback you want to reach the top.</div>
      <a href={`mailto:${FOUNDER_EMAIL}`} style={mail}>{FOUNDER_EMAIL}</a>
    </div>

    <div style={card}>
      <div style={cardTitle}>Updates and community</div>
      <div style={cardText}>Product news and announcements.</div>
      <a href="https://www.instagram.com/cylenai?igsh=NjBuNHFvY2E4bTM1" target="_blank" rel="noreferrer" style={mail}>Instagram @cylenai</a>
    </div>

    <h2 style={{ fontSize: '20px', fontWeight: 500, color: '#fff', margin: '40px 0 12px' }}>To help us answer faster</h2>
    <ul style={{ margin: 0, paddingLeft: '20px', lineHeight: 1.7, color: '#bbb' }}>
      <li style={{ marginBottom: '10px' }}><strong style={{ color: '#fff' }}>Payment problems:</strong> include the email you signed in with, the invoice number (it starts with CY), the plan you chose, and a screenshot of your payment proof.</li>
      <li style={{ marginBottom: '10px' }}><strong style={{ color: '#fff' }}>Bugs:</strong> tell us what you were doing, what you expected, what happened instead, and your device and browser. A screenshot helps a lot.</li>
      <li style={{ marginBottom: '10px' }}><strong style={{ color: '#fff' }}>Account or data requests:</strong> write from the email address of your Cylen account so we can confirm it is you.</li>
      <li style={{ marginBottom: '10px' }}><strong style={{ color: '#fff' }}>Never send</strong> your password, payment PIN or card number. We will never ask for them.</li>
    </ul>

    <h2 style={{ fontSize: '20px', fontWeight: 500, color: '#fff', margin: '40px 0 12px' }}>Where we are</h2>
    <p style={{ lineHeight: 1.7, color: '#bbb', margin: 0 }}>
      TelierNews, Cirebon, West Java, Indonesia. We work online and answer by email. We read every message and reply as soon as we can.
    </p>
  </>
);

const h2Style: React.CSSProperties = { fontSize: '20px', fontWeight: 500, color: '#fff', margin: '40px 0 12px', letterSpacing: '-0.2px' };
const pStyle: React.CSSProperties = { marginBottom: '16px', lineHeight: 1.7 };
const ulStyle: React.CSSProperties = { margin: '0 0 16px', paddingLeft: '20px', lineHeight: 1.7 };

const Body: React.FC<{ doc: PageDoc }> = ({ doc }) => (
  <>
    {doc.updated && <p style={{ ...pStyle, color: '#777', fontSize: '14px' }}>Last updated: {doc.updated}</p>}
    {doc.intro && <p style={{ ...pStyle, color: '#ddd', fontSize: '17px' }}>{doc.intro}</p>}
    {doc.sections.map((s, i) => (
      <section key={i}>
        {s.h && <h2 style={h2Style}>{s.h}</h2>}
        {s.p?.map((t, j) => <p key={j} style={pStyle}>{t}</p>)}
        {s.ul && <ul style={ulStyle}>{s.ul.map((t, j) => <li key={j} style={{ marginBottom: '10px' }}>{t}</li>)}</ul>}
        {s.after?.map((t, j) => <p key={`a${j}`} style={pStyle}>{t}</p>)}
      </section>
    ))}
  </>
);

export const LegalDetail: React.FC<LegalProps> = ({ type, onBack, onNavigate }) => {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [type]);

  const title = type === 'contact' ? CONTACT.title : DOCS[type].title;

  return (
    <div style={{ background: '#000', minHeight: '100dvh', height: '100dvh', width: '100vw', color: '#fff', fontFamily: "'Sora', sans-serif", display: 'flex', flexDirection: 'column', overflowY: 'auto', overflowX: 'hidden' }}>

      <header style={{ padding: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
        <button onClick={onBack} style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', padding: '8px 16px', borderRadius: '100px', cursor: 'pointer', fontSize: '13px' }}>
          &larr; Back to Home
        </button>
      </header>

      <main style={{ flex: 1, padding: '80px 24px 100px', maxWidth: '700px', margin: '0 auto', width: '100%' }}>
        <h1 style={{ fontSize: 'clamp(32px, 6vw, 48px)', fontWeight: 500, letterSpacing: '-1px', marginBottom: '32px' }}>
          {title}
        </h1>
        <div style={{ fontSize: '16px', color: '#bbb' }}>
          {type === 'contact' ? (
            <>
              <p style={{ ...pStyle, color: '#ddd', fontSize: '17px', marginBottom: '32px' }}>{CONTACT.intro}</p>
              <ContactBody />
            </>
          ) : (
            <Body doc={DOCS[type]} />
          )}
        </div>
      </main>

      <Footer onNavigate={onNavigate} />
    </div>
  );
};
