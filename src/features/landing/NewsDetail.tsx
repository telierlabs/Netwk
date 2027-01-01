import React, { useEffect } from 'react';
import { Footer } from './Footer';

const H3: React.CSSProperties = { color: '#fff', fontSize: '20px', fontWeight: 500, marginBottom: '8px' };
const STRONG: React.CSSProperties = { color: '#fff' };

export const NewsDetail: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div style={{
      background: '#000', minHeight: '100dvh', width: '100vw', color: '#fff',
      fontFamily: "'Sora', sans-serif", display: 'flex', flexDirection: 'column',
      overflowY: 'auto', overflowX: 'hidden'
    }}>
      {/* Header Back Button */}
      <header style={{ padding: '24px', position: 'sticky', top: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(12px)', zIndex: 10 }}>
        <button onClick={onBack} style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', padding: '8px 16px', borderRadius: '100px', cursor: 'pointer', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          &larr; Back to Home
        </button>
      </header>

      <main style={{ flex: 1, padding: '20px 24px 100px', maxWidth: '700px', margin: '0 auto', width: '100%' }}>
        <div style={{ fontSize: '13px', color: '#4CAF50', marginBottom: '16px', fontWeight: 500 }}>
          Cirebon, Indonesia — May 31, 2026
        </div>

        <h1 style={{ fontSize: 'clamp(28px, 5vw, 40px)', fontWeight: 600, lineHeight: 1.2, marginBottom: '32px' }}>
          Introducing Cylen Beta: Your All-in-One AI Collaboration Workspace
        </h1>

        <img src="/Cylen_20260531_155254_0000.png" alt="Cylen Beta" style={{ width: '100%', borderRadius: '24px', marginBottom: '40px', border: '1px solid rgba(255,255,255,0.1)' }} />

        <div style={{ color: '#ccc', fontSize: '16px', lineHeight: '1.7', display: 'flex', flexDirection: 'column', gap: '28px' }}>
          <p>We’re excited to launch <strong style={STRONG}>Cylen Beta</strong> — a unified AI workspace designed to solve real problems that creators, developers, students, and teams face every day. Cylen brings several frontier AI models, a set of everyday tools, and shared workspaces into one clean place, so you can stop juggling tabs and subscriptions and simply get the work done.</p>

          <div>
            <h3 style={H3}>The Problem</h3>
            <p>Switching between ChatGPT, Claude, Gemini, and other AI tools is exhausting. Each one has its own subscription, its own limits, and its own strengths. You open too many tabs, copy the same context from one place to another, and still have no easy way to work on the same thread with other people. For many people in Indonesia, paying for several international subscriptions at once is simply not realistic.</p>
          </div>

          <div>
            <h3 style={H3}>Our Solution</h3>
            <p>Cylen brings the best AI models into one clean workspace and chooses the right one for the job. Chat, reason, search, build, create, and collaborate with your team or friends in shared AI Groups, all with one account, priced in rupiah, with a free plan that refreshes every day.</p>
          </div>

          <div>
            <h3 style={H3}>What’s Inside Cylen</h3>
            <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <li><strong style={STRONG}>Cylen Chat.</strong> Everyday questions and deep reasoning in one assistant. Cylen can think step by step, search the web and show its sources, read the files you upload, and remember your preferences across conversations.</li>
              <li><strong style={STRONG}>Cylen Build.</strong> An AI coding assistant that writes, debugs, and explains code in any language, and helps you plan the architecture of a project before you write a line.</li>
              <li><strong style={STRONG}>Cylen Imagine.</strong> Generate and edit images from a prompt, and create short videos, right inside the same conversation.</li>
              <li><strong style={STRONG}>Cylen Voice.</strong> Talk to Cylen naturally with voice conversations instead of typing.</li>
              <li><strong style={STRONG}>Documents.</strong> Ask for a report, a spreadsheet, a slide deck, a PDF, or a ZIP package, and Cylen designs it around your topic rather than pouring it into one fixed template.</li>
            </ul>
          </div>

          <div>
            <h3 style={H3}>Key Feature: AI Groups</h3>
            <p>Create a group, invite your friends or teammates, and use multiple AI models in the same conversation thread. Everyone sees the same discussion, anyone can ask the AI for help, and the answers stay in the thread for the whole group. It is built for study groups, small teams, and creative projects. One place for everything.</p>
          </div>

          <div>
            <h3 style={H3}>Your Space, Organized</h3>
            <p>Cylen keeps a personal library for the documents and images you create, a memory you control so it knows how you like to work, and customization options so the experience fits you. You can see how much storage you use, and you can delete a chat, your history, or your whole account whenever you want.</p>
          </div>

          <div>
            <h3 style={H3}>Automation That Works While You Are Away</h3>
            <p>Schedule a reminder or a recurring task, such as a daily summary of the news you care about. Cylen runs it at the time you choose and sends you a notification when it is done. For people who connect their own apps, the Cylen agent can help with real tasks, only after you give permission.</p>
          </div>

          <div>
            <h3 style={H3}>Privacy and Trust</h3>
            <p>We do not sell your conversations or personal data, and Cylen has no advertising. Sign-in is handled by Google, and we explain exactly what we collect and why in our Privacy Policy. AI can make mistakes, so we show sources and reasoning where possible, and we encourage you to check anything important.</p>
          </div>

          <div>
            <h3 style={H3}>What Comes Next</h3>
            <p>Beta means we are still learning from you. We will keep improving speed, adding tools and languages, and fixing what is not good enough yet. Tell us what you would like Cylen to do through the Contact page, and follow @cylenai on Instagram for updates.</p>
          </div>

          <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '24px', marginTop: '16px' }}>
            <p style={{ fontSize: '14px', color: '#888', fontStyle: 'italic' }}>
              Built by the team behind Telier News under founder Muhamad Rivaldy.
            </p>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};
