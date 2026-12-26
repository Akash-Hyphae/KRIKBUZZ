import React from 'react';
import { useMatchStore } from '../store/useMatchStore.ts';
import { AnalystPanel } from '../components/AnalystPanel.tsx';
import { EmptyState } from '../components/ui/StateViews.tsx';

export const AskAIPage: React.FC = () => {
  const { snapshot } = useMatchStore();

  if (!snapshot) {
    return (
      <EmptyState
        title="AI Assistant unavailable"
        description="Connect to a match feed to query verified database statistics."
      />
    );
  }

  return (
    <div className="space-y-6">
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6">
        <p className="text-xs text-[#56635B]">
          Database-grounded Gemini intelligence · Explicit fact/analysis separation
        </p>
        <h1 className="text-3xl font-semibold text-[#16211C] mt-0.5">
          Ask the Match AI Assistant
        </h1>
        <p className="text-sm text-[#56635B] mt-2 max-w-2xl leading-relaxed">
          Query exact statistics aggregated directly from persisted deliveries, explore tactical briefings from the AI Cricket Analyst, or read three-highlight summaries for any started innings.
        </p>
      </section>

      <AnalystPanel matchId={snapshot.match.id} />
    </div>
  );
};
