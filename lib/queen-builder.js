export const QUEEN_BUILDER_NAME = 'Queen';
export const queenBuilderMessage = (text, plan) => ({ role: 'queen', text: String(text ?? ''), plan });
