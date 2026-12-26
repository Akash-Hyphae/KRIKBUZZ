// Backward-compatible re-exports pointing to the modular Gemini AI services under ./ai/
export {
  getAiTelemetry,
  isGeminiConfigured,
  generateBallCommentary,
  askTheMatch,
  moderateChatWithGemini,
  runFullChatModeration,
  generateInningsSummary,
  analyzeMatchWithAI,
} from './ai/index.ts';
