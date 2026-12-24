import type { Provider } from './types.ts';

const api = (id: string, name: string, baseUrl: string, env: string, keyUrl: string, more: Partial<Provider> = {}): Provider =>
  ({ id, name, kind: 'api', engine: 'api', wire: 'chat', baseUrl, env: env.split(' '), keyUrl, ...more });
const local = (id: string, name: string, baseUrl: string, more: Partial<Provider> = {}): Provider =>
  ({ id, name, kind: 'local', engine: 'api', wire: 'chat', baseUrl, noKey: true, ...more });
const agent = (id: string, name: string, command: string[], note: string): Provider => ({ id, name, kind: 'agent', engine: 'acp', command, note });

/** Built-in services. Users add their own with any OpenAI- or Anthropic-compatible address. */
export const CATALOG: Provider[] = [
  // Subscriptions, each through its maker's own unmodified program and sign-in.
  { id: 'claude-plan', name: 'Claude plan', kind: 'plan', engine: 'claude', command: ['claude'], note: 'Uses the Claude Code program you are signed in to.' },
  { id: 'chatgpt-plan', name: 'ChatGPT plan', kind: 'plan', engine: 'codex', command: ['codex'], note: 'Uses the Codex program you are signed in to.' },
  { id: 'google-plan', name: 'Google AI plan', kind: 'plan', engine: 'acp', command: ['agy', 'acp'], note: 'Uses the Antigravity program you are signed in to.' },

  agent('copilot', 'GitHub Copilot', ['copilot', '--acp'], 'Uses Copilot CLI and its sign-in.'),
  agent('opencode', 'OpenCode', ['opencode', 'acp'], 'Uses OpenCode and the services set up in it.'),
  agent('gemini-cli', 'Gemini CLI', ['gemini', '--acp'], 'For Gemini Code Assist or a paid API key.'),
  agent('cline', 'Cline', ['cline', '--acp'], 'Uses Cline and the services set up in it.'),
  agent('goose', 'Goose', ['goose', 'acp'], 'Uses Goose and the services set up in it.'),
  agent('qwen-code', 'Qwen Code', ['qwen', '--acp'], 'Uses Qwen Code and its sign-in.'),
  agent('kimi-cli', 'Kimi CLI', ['kimi', 'acp'], 'Uses Kimi CLI and its sign-in.'),

  // One key, many models.
  api('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'OPENROUTER_API_KEY', 'https://openrouter.ai/keys', { note: 'Hundreds of models. IDs ending in :free cost nothing.' }),
  api('vercel', 'Vercel AI Gateway', 'https://ai-gateway.vercel.sh/v1', 'AI_GATEWAY_API_KEY', 'https://vercel.com/ai-gateway'),
  api('nvidia', 'NVIDIA NIM', 'https://integrate.api.nvidia.com/v1', 'NVIDIA_API_KEY', 'https://build.nvidia.com', { note: 'Free trial credits for many open models.' }),
  api('huggingface', 'Hugging Face', 'https://router.huggingface.co/v1', 'HF_TOKEN HUGGINGFACE_API_KEY', 'https://huggingface.co/settings/tokens'),
  api('requesty', 'Requesty', 'https://router.requesty.ai/v1', 'REQUESTY_API_KEY', 'https://app.requesty.ai'),
  api('opencode-zen', 'OpenCode Zen', 'https://opencode.ai/zen/v1', 'OPENCODE_API_KEY', 'https://opencode.ai/auth'),
  api('poe', 'Poe', 'https://api.poe.com/v1', 'POE_API_KEY', 'https://poe.com/api_key'),

  // Model makers.
  api('google', 'Google AI Studio', 'https://generativelanguage.googleapis.com/v1beta/openai', 'GEMINI_API_KEY GOOGLE_API_KEY', 'https://aistudio.google.com/apikey', { freeOnly: 'helium|hydrogen|gemma', note: 'Guarded to models with a free tier. Google may use free-tier content to improve its products.' }),
  api('openai', 'OpenAI', 'https://api.openai.com/v1', 'OPENAI_API_KEY', 'https://platform.openai.com/api-keys', { wire: 'responses' }),
  api('anthropic', 'Anthropic', 'https://api.anthropic.com/v1', 'ANTHROPIC_API_KEY', 'https://platform.claude.com/settings/keys', { wire: 'anthropic' }),
  api('xai', 'xAI', 'https://api.x.ai/v1', 'XAI_API_KEY', 'https://console.x.ai'),
  api('mistral', 'Mistral', 'https://api.mistral.ai/v1', 'MISTRAL_API_KEY', 'https://console.mistral.ai/api-keys'),
  api('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 'DEEPSEEK_API_KEY', 'https://platform.deepseek.com/api_keys'),
  api('moonshot', 'Moonshot (Kimi)', 'https://api.moonshot.ai/v1', 'MOONSHOT_API_KEY', 'https://platform.moonshot.ai/console/api-keys'),
  api('zai', 'Z.ai (GLM)', 'https://api.z.ai/api/paas/v4', 'ZAI_API_KEY', 'https://z.ai/manage-apikey/apikey-list'),
  api('minimax', 'MiniMax', 'https://api.minimax.io/v1', 'MINIMAX_API_KEY', 'https://platform.minimax.io'),
  api('qwen', 'Alibaba Qwen', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'DASHSCOPE_API_KEY', 'https://modelstudio.console.alibabacloud.com'),
  api('cohere', 'Cohere', 'https://api.cohere.ai/compatibility/v1', 'COHERE_API_KEY CO_API_KEY', 'https://dashboard.cohere.com/api-keys'),
  api('perplexity', 'Perplexity', 'https://api.perplexity.ai', 'PERPLEXITY_API_KEY', 'https://www.perplexity.ai/settings/api', { models: ['sonar', 'sonar-pro', 'sonar-reasoning-pro'] }),
  api('ai21', 'AI21', 'https://api.ai21.com/studio/v1', 'AI21_API_KEY', 'https://studio.ai21.com'),
  api('inception', 'Inception', 'https://api.inceptionlabs.ai/v1', 'INCEPTION_API_KEY', 'https://platform.inceptionlabs.ai'),
  api('upstage', 'Upstage', 'https://api.upstage.ai/v1', 'UPSTAGE_API_KEY', 'https://console.upstage.ai'),

  // Fast or low-cost hosts for open models.
  api('groq', 'Groq', 'https://api.groq.com/openai/v1', 'GROQ_API_KEY', 'https://console.groq.com/keys', { note: 'Very fast, with a free tier.' }),
  api('cerebras', 'Cerebras', 'https://api.cerebras.ai/v1', 'CEREBRAS_API_KEY', 'https://cloud.cerebras.ai', { note: 'Very fast, with a free tier.' }),
  api('sambanova', 'SambaNova', 'https://api.sambanova.ai/v1', 'SAMBANOVA_API_KEY', 'https://cloud.sambanova.ai/apis'),
  api('together', 'Together AI', 'https://api.together.xyz/v1', 'TOGETHER_API_KEY', 'https://api.together.ai/settings/api-keys'),
  api('fireworks', 'Fireworks', 'https://api.fireworks.ai/inference/v1', 'FIREWORKS_API_KEY', 'https://app.fireworks.ai/settings/users/api-keys'),
  api('deepinfra', 'DeepInfra', 'https://api.deepinfra.com/v1/openai', 'DEEPINFRA_API_KEY DEEPINFRA_TOKEN', 'https://deepinfra.com/dash/api_keys'),
  api('nebius', 'Nebius Token Factory', 'https://api.tokenfactory.nebius.com/v1', 'NEBIUS_API_KEY', 'https://tokenfactory.nebius.com'),
  api('novita', 'Novita', 'https://api.novita.ai/openai/v1', 'NOVITA_API_KEY', 'https://novita.ai/settings/key-management'),
  api('siliconflow', 'SiliconFlow', 'https://api.siliconflow.com/v1', 'SILICONFLOW_API_KEY', 'https://cloud.siliconflow.com/account/ak'),
  api('baseten', 'Baseten', 'https://inference.baseten.co/v1', 'BASETEN_API_KEY', 'https://app.baseten.co/settings/api_keys'),
  api('featherless', 'Featherless', 'https://api.featherless.ai/v1', 'FEATHERLESS_API_KEY', 'https://featherless.ai/account/api-keys'),
  api('chutes', 'Chutes', 'https://llm.chutes.ai/v1', 'CHUTES_API_KEY', 'https://chutes.ai/app/api'),
  api('venice', 'Venice', 'https://api.venice.ai/api/v1', 'VENICE_API_KEY', 'https://venice.ai/settings/api'),
  api('parasail', 'Parasail', 'https://api.parasail.io/v1', 'PARASAIL_API_KEY', 'https://www.saas.parasail.io/keys'),
  api('friendli', 'FriendliAI', 'https://api.friendli.ai/serverless/v1', 'FRIENDLI_TOKEN', 'https://friendli.ai/suite'),
  api('scaleway', 'Scaleway', 'https://api.scaleway.ai/v1', 'SCW_SECRET_KEY', 'https://console.scaleway.com/iam/api-keys'),
  api('ollama-cloud', 'Ollama Cloud', 'https://ollama.com', 'OLLAMA_API_KEY', 'https://ollama.com/settings/keys', { wire: 'ollama' }),

  // This computer.
  local('ollama', 'Ollama', 'http://127.0.0.1:11434', { wire: 'ollama' }),
  local('lmstudio', 'LM Studio', 'http://127.0.0.1:1234/v1'),
  local('llamacpp', 'llama.cpp server', 'http://127.0.0.1:8080/v1'),
  local('vllm', 'vLLM', 'http://127.0.0.1:8000/v1'),
  local('jan', 'Jan', 'http://127.0.0.1:1337/v1'),
  local('koboldcpp', 'KoboldCpp', 'http://127.0.0.1:5001/v1'),
  local('gpt4all', 'GPT4All', 'http://127.0.0.1:4891/v1'),
  local('docker', 'Docker Model Runner', 'http://127.0.0.1:12434/engines/v1'),
  local('lemonade', 'Lemonade', 'http://127.0.0.1:13305/api/v1'),
];
