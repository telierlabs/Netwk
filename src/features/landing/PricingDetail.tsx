import React, { useEffect, useState } from 'react';
import { Footer } from './Footer';

type Period = 'weekly' | 'monthly';

interface Plan {
  id: string;
  name: string;
  tagline: string;
  intro: string;
  popular?: boolean;
  weekly: string;
  monthly: string;
  aiBenefits: string[];
  moreBenefits: string[];
}

const SHARED_MORE = [
  'Analytics dashboard',
  'Invite friends to collaborate',
  'Scheduled task automation',
  'Personalize your Cylen experience',
  'Personal library',
];

const PLANS: Plan[] = [
  {
    id: 'lite',
    name: 'Lite',
    intro: 'Our introductory plan',
    tagline: 'All your daily AI needs in one plan',
    weekly: 'Rp169.000',
    monthly: 'Rp725.000',
    aiBenefits: [
      'Higher chat limits',
      'Image generation & editing',
      'Document creation',
      'Code generation',
      'Limited video generation',
      'Access to multiple AIs',
      'AI voice conversations',
      'File and data analysis',
      'Basic search',
    ],
    moreBenefits: SHARED_MORE,
  },
  {
    id: 'plus',
    name: 'Plus',
    intro: 'Everything in Lite, and',
    tagline: 'More usage compared to Lite',
    popular: true,
    weekly: 'Rp249.000',
    monthly: 'Rp1.067.000',
    aiBenefits: [
      'Image generation & editing',
      'More video generation',
      'More document creation',
      'Code generation',
      'Access to multiple AIs',
      'Longer AI voice conversations',
      'Larger file and data analysis',
      'Faster responses',
      'Access to deep research',
    ],
    moreBenefits: SHARED_MORE,
  },
  {
    id: 'pro',
    name: 'Pro',
    intro: 'Everything in Plus, and',
    tagline: 'Much more usage compared to Plus',
    weekly: 'Rp379.000',
    monthly: 'Rp1.625.000',
    aiBenefits: [
      'Latest models first',
      'Priority access at peak times',
      'Fastest responses and generation',
      'Larger storage and history',
    ],
    moreBenefits: [],
  },
];

const FAQ: { q: string; a: string }[] = [
  {
    q: 'Is there a free plan?',
    a: 'Yes. Every account gets a fresh free usage allowance each day. It resets at 00:00 Western Indonesia Time (WIB), so you can always come back and use Cylen without paying.',
  },
  {
    q: 'What is the difference between weekly and monthly?',
    a: 'Weekly gives you 7 days of a plan, monthly gives you 30 days. Per day, the price is about the same, so choose the one that fits how long you want to use Cylen. New monthly subscribers get 21% off their first monthly payment.',
  },
  {
    q: 'How do I pay?',
    a: 'Payments are processed securely by DOKU. Choose your plan, pick a payment method at checkout, and pay. With a bank virtual account you can pay from most e-wallets and banking apps, not only from that bank. We never see or store your card number, bank login or PIN.',
  },
  {
    q: 'When does my plan start?',
    a: 'Right after your payment is confirmed, usually within a few seconds. Go back to Cylen after paying and you will see a confirmation and your new plan.',
  },
  {
    q: 'Does my plan renew automatically?',
    a: 'No. Every plan is a single payment for one period. We never charge you again by ourselves. When you want to continue, renew from the app.',
  },
  {
    q: 'What happens when my plan ends?',
    a: 'Your account goes back to the Free plan. Your chats, documents and library stay where they are. We send you a notice before your plan ends and again when it has ended, in the app and as a notification if you turned notifications on.',
  },
  {
    q: 'What if I use up my plan allowance early?',
    a: 'Cylen keeps working with the free daily allowance until it resets at 00:00 WIB. You can renew or upgrade at any time to continue with your plan allowance.',
  },
  {
    q: 'I paid but my plan did not start. What now?',
    a: 'Open Cylen again and wait a few seconds, because it checks your payment when you come back. If it still has not started, email support@cylenai.com with your invoice number and a screenshot of your payment proof, and we will fix it.',
  },
  {
    q: 'Can I get a refund?',
    a: 'Paid plans start immediately, so payments are generally not refundable once the plan is active. If you were charged twice, or charged without your plan starting, contact us and we will make it right.',
  },
];

// Penjelasan tambahan: cara langganan, cara kerja batas pemakaian, dan penyimpanan
const EXPLAIN: { title: string; intro?: string; items: { q: string; a: string }[] }[] = [
  {
    title: 'How to subscribe',
    intro: 'It takes about a minute and works from your phone.',
    items: [
      { q: '1. Choose a plan', a: 'Open Cylen, tap your profile, then Subscribe. Pick Lite, Plus or Pro, and choose weekly (7 days) or monthly (30 days).' },
      { q: '2. Pay with a virtual account', a: 'Pick BRI or BNI and you get a virtual account number from DOKU. Pay it from any mobile banking app, ATM or internet banking.' },
      { q: '3. Your plan starts by itself', a: 'Once the payment is confirmed, usually within seconds, your plan is active and you get a confirmation in the app. There is nothing else to do.' },
      { q: '4. Renew when you want to', a: 'Plans never renew by themselves. Before your plan ends we send you a notice, and you can renew from the app whenever you like.' },
    ],
  },
  {
    title: 'How usage works',
    intro: 'Cylen does not count your words or messages. What you can do depends on how you use it.',
    items: [
      { q: 'Chat, search, coding and agents', a: 'These follow your usage pattern. Normal day-to-day use is fine on any plan. Very heavy use in a short time may slow down or pause until your allowance refills, and higher plans give you more room. Search on Free and Lite is basic, and Plus and Pro add deeper search.' },
      { q: 'Images, video, documents and voice', a: 'These are limited per day, because they take more to produce. The free plan has a small daily amount that resets at 00:00 WIB, and paid plans give you more. Plus and Pro get the most.' },
      { q: 'When your allowance runs out', a: 'Cylen does not stop working. You go back to the free daily allowance until it resets at 00:00 WIB, or you can renew or upgrade to continue with your plan.' },
      { q: 'Groups', a: 'When someone calls AI in a group, the group\'s AI rule decides who it counts for. With Admins only, it uses the group creator\'s allowance, which the creator shares with all members. With Every member, each person uses their own allowance, even if someone else created the group.' },
    ],
  },
  {
    title: 'Storage and your data',
    items: [
      { q: 'What is saved', a: 'Your chats, group conversations, documents and files you create, saved images and videos, your library, and your memory (things you ask Cylen to remember) are saved to your account so they are there on any device.' },
      { q: 'You stay in control', a: 'You can delete a chat, a document, your memory, or all your chats at any time from Settings > Data & Privacy. Deleted items are removed from your account.' },
      { q: 'If you delete your account', a: 'Your account and the data linked to it are deleted. This cannot be undone, so export what you need first.' },
      { q: 'Your plan ended?', a: 'Your chats, documents and library stay. You go back to the Free plan and keep using what you have saved.' },
    ],
  },
];

const Check: React.FC<{ color?: string }> = ({ color = '#4CAF50' }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '2px' }}>
    <polyline points="20 6 9 17 4 12"></polyline>
  </svg>
);

export const PricingDetail: React.FC<{ onBack: () => void, onLogin: () => void }> = ({ onBack, onLogin }) => {
  const [period, setPeriod] = useState<Period>('weekly');

  useEffect(() => { 
    window.scrollTo(0, 0); 
  }, []);

  return (
    <div style={{ background: '#000', minHeight: '100dvh', height: '100dvh', width: '100vw', color: '#fff', fontFamily: "'Sora', sans-serif", display: 'flex', flexDirection: 'column', overflowY: 'auto', overflowX: 'hidden' }}>
      
      {/* Header */}
      <header style={{ padding: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
        <button onClick={onBack} style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', padding: '8px 16px', borderRadius: '100px', cursor: 'pointer', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          &larr; Back to Home
        </button>
        <button onClick={onLogin} style={{ background: '#fff', color: '#000', padding: '8px 16px', borderRadius: '100px', cursor: 'pointer', fontSize: '13px', fontWeight: 600, border: 'none' }}>
          Try Cylen
        </button>
      </header>

      <main style={{ flex: 1, padding: '80px 24px 100px', maxWidth: '1000px', margin: '0 auto', width: '100%' }}>
        
        <div style={{ textAlign: 'center', marginBottom: '48px' }}>
          <h1 style={{ fontSize: 'clamp(36px, 6vw, 48px)', fontWeight: 500, letterSpacing: '-1px', lineHeight: 1.1, marginBottom: '24px' }}>
            Pricing
          </h1>
          <p style={{ fontSize: '18px', color: '#888', lineHeight: 1.6 }}>
            One subscription. Access to everything.
          </p>
        </div>

        {/* Toggle Weekly / Monthly */}
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '48px' }}>
          <div style={{ display: 'inline-flex', background: '#111', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '100px', padding: '4px' }}>
            {(['weekly', 'monthly'] as Period[]).map(p => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                style={{
                  padding: '10px 24px',
                  borderRadius: '100px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 500,
                  fontFamily: 'inherit',
                  background: period === p ? '#2a2a2a' : 'transparent',
                  color: period === p ? '#fff' : '#888',
                  textTransform: 'capitalize',
                }}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '24px', marginBottom: '48px' }}>
          {PLANS.map(plan => (
            <div
              key={plan.id}
              style={{
                background: plan.popular ? 'linear-gradient(180deg, #1a1a1a 0%, #0a0a0a 100%)' : '#111',
                padding: '40px 28px',
                borderRadius: '24px',
                border: plan.popular ? '1px solid rgba(255,255,255,0.15)' : '1px solid rgba(255,255,255,0.05)',
                display: 'flex',
                flexDirection: 'column',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              {plan.popular && (
                <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '4px', background: 'linear-gradient(90deg, #3498db, #9b59b6)' }}></div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <div style={{ fontSize: '22px', fontWeight: 500, color: '#fff' }}>{plan.name}</div>
                {plan.popular && (
                  <span style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', padding: '4px 10px', borderRadius: '100px', color: '#ddd' }}>Most popular</span>
                )}
              </div>
              <div style={{ fontSize: '12px', color: '#777', marginBottom: '4px' }}>{plan.intro}</div>
              <p style={{ fontSize: '14px', color: '#aaa', marginBottom: '24px', minHeight: '40px', lineHeight: 1.5 }}>{plan.tagline}</p>

              <div style={{ fontSize: '36px', fontWeight: 600, color: '#fff', marginBottom: '4px' }}>
                {period === 'weekly' ? plan.weekly : plan.monthly}
                <span style={{ fontSize: '14px', color: '#666', fontWeight: 400, marginLeft: '6px' }}>{period}</span>
              </div>
              <div style={{ fontSize: '12px', color: '#666', marginBottom: '28px' }}>
                {period === 'weekly' ? 'Billed for 7 days, switch anytime' : 'Billed for 30 days, 21% off your first month'}
              </div>

              <div style={{ fontSize: '12px', color: '#777', marginBottom: '12px' }}>AI benefits</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: plan.moreBenefits.length ? '24px' : '32px' }}>
                {plan.aiBenefits.map(b => (
                  <div key={b} style={{ display: 'flex', gap: '12px', fontSize: '14px', color: '#ccc' }}><Check /> {b}</div>
                ))}
              </div>

              {plan.moreBenefits.length > 0 && (
                <>
                  <div style={{ fontSize: '12px', color: '#777', marginBottom: '12px' }}>More benefits</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '32px' }}>
                    {plan.moreBenefits.map(b => (
                      <div key={b} style={{ display: 'flex', gap: '12px', fontSize: '14px', color: '#ccc' }}><Check /> {b}</div>
                    ))}
                  </div>
                </>
              )}

              <button onClick={onLogin} style={{ marginTop: 'auto', padding: '16px', borderRadius: '100px', background: plan.popular ? '#fff' : '#333', color: plan.popular ? '#000' : '#fff', fontSize: '15px', fontWeight: 600, border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>
                Get {plan.name}
              </button>
            </div>
          ))}
        </div>

        <p style={{ textAlign: 'center', fontSize: '12px', color: '#666', lineHeight: 1.6, marginBottom: '80px' }}>
          Prices are in Indonesian rupiah (IDR). One payment per period, no automatic renewal. Renew anytime.
        </p>

        {EXPLAIN.map(sec => (
          <section key={sec.title} style={{ maxWidth: '700px', margin: '0 auto 72px' }}>
            <h2 style={{ fontSize: '28px', fontWeight: 500, letterSpacing: '-0.5px', marginBottom: '12px' }}>{sec.title}</h2>
            {sec.intro && <p style={{ fontSize: '15px', color: '#888', lineHeight: 1.7, marginBottom: '32px' }}>{sec.intro}</p>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {sec.items.map(item => (
                <div key={item.q} style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '18px' }}>
                  <h3 style={{ fontSize: '17px', fontWeight: 500, color: '#fff', marginBottom: '8px' }}>{item.q}</h3>
                  <p style={{ fontSize: '15px', color: '#aaa', lineHeight: 1.7, margin: 0 }}>{item.a}</p>
                </div>
              ))}
            </div>
          </section>
        ))}

        {/* Cara kerja & pertanyaan umum */}
        <section style={{ maxWidth: '700px', margin: '0 auto' }}>
          <h2 style={{ fontSize: '28px', fontWeight: 500, letterSpacing: '-0.5px', marginBottom: '12px' }}>How billing works</h2>
          <p style={{ fontSize: '15px', color: '#888', lineHeight: 1.7, marginBottom: '40px' }}>
            No surprises. You pay once for a period, you use Cylen for that period, and nothing is charged again unless you decide to renew.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
            {FAQ.map(item => (
              <div key={item.q} style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '20px' }}>
                <h3 style={{ fontSize: '17px', fontWeight: 500, color: '#fff', marginBottom: '8px' }}>{item.q}</h3>
                <p style={{ fontSize: '15px', color: '#aaa', lineHeight: 1.7, margin: 0 }}>{item.a}</p>
              </div>
            ))}
          </div>

          <p style={{ fontSize: '14px', color: '#777', lineHeight: 1.7, marginTop: '40px' }}>
            Still have a question about plans or payments? Write to <a href="mailto:support@cylenai.com" style={{ color: '#4CAF50', textDecoration: 'none' }}>support@cylenai.com</a>.
          </p>
        </section>

      </main>
      <Footer />
    </div>
  );
};
