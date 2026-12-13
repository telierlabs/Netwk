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
    weekly: 'Rp129.000',
    monthly: 'Rp349.000',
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
    weekly: 'Rp199.000',
    monthly: 'Rp549.000',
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
    weekly: 'Rp299.000',
    monthly: 'Rp799.000',
    aiBenefits: [
      'Latest models first',
      'Priority access at peak times',
      'Fastest responses and generation',
      'Larger storage and history',
    ],
    moreBenefits: [],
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
                {period === 'weekly' ? 'Flexible, switch anytime' : 'Save compared to weekly'}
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

        <p style={{ textAlign: 'center', fontSize: '12px', color: '#666', lineHeight: 1.6 }}>
          Prices exclude tax. One-time payment per period, no automatic renewal. Renew anytime.
        </p>

      </main>
      <Footer />
    </div>
  );
};
