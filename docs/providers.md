# Supported Providers & Wire Protocols

Apex Harness includes **58 built-in provider entries** defined in [`src/core/catalog.ts`](../src/core/catalog.ts), plus unlimited user-defined HTTP API endpoints and Agent Client Protocol (ACP) agents.

## 1. Subscription Plans (Local Official CLIs)

Each plan connects through the vendor's unmodified local CLI program using your own local authentication. Apex Harness does not handle your password or OAuth tokens and strips conflicting API-key environment variables before spawning the CLI.

| Provider ID | Name | Command | Protocol |
| --- | --- | --- | --- |
| `claude-plan` | Claude plan | `claude` | Claude Code `stream-json` stdio (`src/core/engines/claude.ts`) |
| `chatgpt-plan` | ChatGPT plan | `codex` | Codex `app-server` JSON-RPC stdio (`src/core/engines/codex.ts`) |
| `google-plan` | Google AI plan | `agy acp` | Agent Client Protocol stdio (`src/core/engines/acp.ts`) |

> **Usage & Compliance Reminder:** Subscription plan integrations are intended for personal use with your own local sign-in. Never share your `~/.apex-harness` folder, sign-in sessions, or API keys, and consult each vendor's terms before distributing or building commercial services on top of subscription CLIs.

---

## 2. External ACP Coding Agents

Any installed CLI that speaks the [Agent Client Protocol (ACP)](https://agentclientprotocol.com/) can be orchestrated through `src/core/engines/acp.ts`. Built-in entries:

| Provider ID | Name | Command |
| --- | --- | --- |
| `copilot` | GitHub Copilot | `copilot --acp` |
| `opencode` | OpenCode | `opencode acp` |
| `gemini-cli` | Gemini CLI | `gemini --acp` |
| `cline` | Cline | `cline --acp` |
| `goose` | Goose | `goose acp` |
| `qwen-code` | Qwen Code | `qwen --acp` |
| `kimi-cli` | Kimi CLI | `kimi acp` |

Apex Harness inspects the agent's advertised modes and **never** selects an agent's self-auto-approve ("yolo") mode, ensuring tool permissions continue to route through `src/core/policy.ts`.

---

## 3. Direct API Services (39 Built-In)

Direct API providers run through Apex Harness's built-in streaming loop (`src/core/engines/api.ts` + `src/core/engines/wires.ts`), gaining full access to Apex's 10 built-in tools, skills, memory, helpers, web search, custom argv tools, and MCP connections.

API keys can be stored encrypted in **Settings → Brains** (`SafeVault`) or read from the environment variables listed below (keys saved in `SafeVault` take precedence over environment variables).

### Wire Formats
- `chat`: OpenAI-compatible `POST /chat/completions` (SSE streaming, `<think>` splitting, reasoning deltas, Google thought-signature passthrough)
- `responses`: OpenAI Responses API `POST /responses` (`store: false`, encrypted reasoning passthrough)
- `anthropic`: Anthropic Messages API `POST /messages` (`anthropic-version: 2023-06-01`, prompt caching, thinking/signature blocks)
- `ollama`: Ollama Chat API `POST /api/chat` (NDJSON streaming, `/api/tags` capability filtering)

### Built-In API Catalog

| Category | Provider ID | Name | Wire | Env Var(s) |
| --- | --- | --- | --- | --- |
| Aggregators | `openrouter` | OpenRouter | `chat` | `OPENROUTER_API_KEY` |
| Aggregators | `vercel` | Vercel AI Gateway | `chat` | `AI_GATEWAY_API_KEY` |
| Aggregators | `nvidia` | NVIDIA NIM | `chat` | `NVIDIA_API_KEY` |
| Aggregators | `huggingface` | Hugging Face | `chat` | `HF_TOKEN`, `HUGGINGFACE_API_KEY` |
| Aggregators | `requesty` | Requesty | `chat` | `REQUESTY_API_KEY` |
| Aggregators | `opencode-zen` | OpenCode Zen | `chat` | `OPENCODE_API_KEY` |
| Aggregators | `poe` | Poe | `chat` | `POE_API_KEY` |
| Model Makers | `google` | Google AI Studio *(free-tier guarded by default)* | `chat` | `GEMINI_API_KEY`, `GOOGLE_API_KEY` |
| Model Makers | `openai` | OpenAI | `responses` | `OPENAI_API_KEY` |
| Model Makers | `anthropic` | Anthropic | `anthropic` | `ANTHROPIC_API_KEY` |
| Model Makers | `xai` | xAI | `chat` | `XAI_API_KEY` |
| Model Makers | `mistral` | Mistral | `chat` | `MISTRAL_API_KEY` |
| Model Makers | `deepseek` | DeepSeek | `chat` | `DEEPSEEK_API_KEY` |
| Model Makers | `moonshot` | Moonshot (Kimi) | `chat` | `MOONSHOT_API_KEY` |
| Model Makers | `zai` | Z.ai (GLM) | `chat` | `ZAI_API_KEY` |
| Model Makers | `minimax` | MiniMax | `chat` | `MINIMAX_API_KEY` |
| Model Makers | `qwen` | Alibaba Qwen | `chat` | `DASHSCOPE_API_KEY` |
| Model Makers | `cohere` | Cohere | `chat` | `COHERE_API_KEY`, `CO_API_KEY` |
| Model Makers | `perplexity` | Perplexity | `chat` | `PERPLEXITY_API_KEY` |
| Model Makers | `ai21` | AI21 | `chat` | `AI21_API_KEY` |
| Model Makers | `inception` | Inception | `chat` | `INCEPTION_API_KEY` |
| Model Makers | `upstage` | Upstage | `chat` | `UPSTAGE_API_KEY` |
| Inference Hosts | `groq` | Groq | `chat` | `GROQ_API_KEY` |
| Inference Hosts | `cerebras` | Cerebras | `chat` | `CEREBRAS_API_KEY` |
| Inference Hosts | `sambanova` | SambaNova | `chat` | `SAMBANOVA_API_KEY` |
| Inference Hosts | `together` | Together AI | `chat` | `TOGETHER_API_KEY` |
| Inference Hosts | `fireworks` | Fireworks | `chat` | `FIREWORKS_API_KEY` |
| Inference Hosts | `deepinfra` | DeepInfra | `chat` | `DEEPINFRA_API_KEY`, `DEEPINFRA_TOKEN` |
| Inference Hosts | `nebius` | Nebius Token Factory | `chat` | `NEBIUS_API_KEY` |
| Inference Hosts | `novita` | Novita | `chat` | `NOVITA_API_KEY` |
| Inference Hosts | `siliconflow` | SiliconFlow | `chat` | `SILICONFLOW_API_KEY` |
| Inference Hosts | `baseten` | Baseten | `chat` | `BASETEN_API_KEY` |
| Inference Hosts | `featherless` | Featherless | `chat` | `FEATHERLESS_API_KEY` |
| Inference Hosts | `chutes` | Chutes | `chat` | `CHUTES_API_KEY` |
| Inference Hosts | `venice` | Venice | `chat` | `VENICE_API_KEY` |
| Inference Hosts | `parasail` | Parasail | `chat` | `PARASAIL_API_KEY` |
| Inference Hosts | `friendli` | FriendliAI | `chat` | `FRIENDLI_TOKEN` |
| Inference Hosts | `scaleway` | Scaleway | `chat` | `SCW_SECRET_KEY` |
| Inference Hosts | `ollama-cloud` | Ollama Cloud | `ollama` | `OLLAMA_API_KEY` |

---

## 4. Local Model Servers (9 Built-In)

Local providers require no API key and connect only to loopback addresses (`127.0.0.1`):

| Provider ID | Name | Default Base URL | Wire |
| --- | --- | --- | --- |
| `ollama` | Ollama | `http://127.0.0.1:11434` | `ollama` |
| `lmstudio` | LM Studio | `http://127.0.0.1:1234/v1` | `chat` |
| `llamacpp` | llama.cpp server | `http://127.0.0.1:8080/v1` | `chat` |
| `vllm` | vLLM | `http://127.0.0.1:8000/v1` | `chat` |
| `jan` | Jan | `http://127.0.0.1:1337/v1` | `chat` |
| `koboldcpp` | KoboldCpp | `http://127.0.0.1:5001/v1` | `chat` |
| `gpt4all` | GPT4All | `http://127.0.0.1:4891/v1` | `chat` |
| `docker` | Docker Model Runner | `http://127.0.0.1:12434/engines/v1` | `chat` |
| `lemonade` | Lemonade | `http://127.0.0.1:13305/api/v1` | `chat` |

---

## 5. Adding Custom Providers

In **Settings → Brains → Add another service**, you can register:
- **Custom HTTP / Local Service**: Choose `chat`, `responses`, `anthropic`, or `ollama` wire format. Remote endpoints **must** use `https://` without embedded credentials; `http://` is permitted only for local/private hosts. Changing a custom provider's `baseUrl` automatically clears its saved API key so keys can never be silently redirected.
- **Custom ACP Agent**: Specify an executable and arguments (for example `myagent --acp`), executed directly without a shell.

## Checking Provider Reachability

To check whether built-in API endpoints currently respond without sending any API key or personal data:

```bash
node scripts/check-providers.ts
```
