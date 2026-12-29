/** HTTP side of the MCP endpoint: `POST /mcp/<connection token>`. */
import { makeFunctionReference, type FunctionReference } from 'convex/server';
import { httpAction, type ActionCtx } from './_generated/server';
import { hashToken } from './aiConnections';
import { handleMcpMessage, type ToolContent } from './mcpProtocol';
import type { Id } from './_generated/dataModel';

const MAX_BODY_LENGTH = 200_000;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const ref = <Type extends 'query' | 'mutation'>(name: string) =>
  makeFunctionReference<Type, Record<string, unknown>, unknown>(
    name
  ) as unknown as FunctionReference<Type, 'internal', Record<string, unknown>, unknown>;

const authenticate = ref<'mutation'>('aiConnections:authenticate');
const listAttempts = ref<'query'>('topikMcp:listAttempts');
const getWritingSubmission = ref<'query'>('topikMcp:getWritingSubmission');
const saveWritingEvaluation = ref<'mutation'>('topikMcp:saveWritingEvaluation');
const getObjectiveReview = ref<'query'>('topikMcp:getObjectiveReview');

const text = (value: unknown): ToolContent => ({ type: 'text', text: JSON.stringify(value) });

/** Inline a chart so the model can actually see it; on failure the URL remains. */
async function imageContent(url: string): Promise<ToolContent | null> {
  try {
    const response = await fetch(url);
    const mimeType = response.headers.get('content-type')?.split(';')[0].trim() ?? '';
    if (!response.ok || !IMAGE_TYPES.includes(mimeType)) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) return null;
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return { type: 'image', data: btoa(binary), mimeType };
  } catch {
    return null;
  }
}

async function runTool(
  ctx: ActionCtx,
  userId: Id<'users'>,
  name: string,
  args: Record<string, unknown>
): Promise<ToolContent[]> {
  switch (name) {
    case 'list_my_topik_attempts':
      return [text(await ctx.runQuery(listAttempts, { userId }))];
    case 'get_writing_submission': {
      const submission = (await ctx.runQuery(getWritingSubmission, {
        userId,
        sessionId: args.session_id,
      })) as { questions: Array<{ question_number: number; image_url: string | null }> };
      const content = [text(submission)];
      for (const question of submission.questions) {
        const image = question.image_url ? await imageContent(question.image_url) : null;
        if (image) {
          content.push({ type: 'text', text: `Image for question ${question.question_number}:` });
          content.push(image);
        }
      }
      return content;
    }
    case 'save_writing_evaluation':
      return [
        text(
          await ctx.runMutation(saveWritingEvaluation, {
            userId,
            sessionId: args.session_id,
            evaluations: args.evaluations,
          })
        ),
      ];
    default:
      return [
        text(
          await ctx.runQuery(getObjectiveReview, {
            userId,
            attemptId: args.attempt_id,
            ...(args.question_numbers ? { questionNumbers: args.question_numbers } : {}),
          })
        ),
      ];
  }
}

const reply = (status: number, body: unknown = null, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(body === null ? {} : { 'Content-Type': 'application/json' }),
      'Cache-Control': 'no-store',
      ...headers,
    },
  });

export const mcpPost = httpAction(async (ctx, request) => {
  const token = new URL(request.url).pathname.slice('/mcp/'.length);
  const userId = /^[0-9a-f]{64}$/.test(token)
    ? ((await ctx.runMutation(authenticate, {
        tokenHash: await hashToken(token),
      })) as Id<'users'> | null)
    : null;
  // 404, not 401: a 401 would send clients looking for an OAuth server.
  if (!userId) return reply(404, { error: 'This Duhan connection link is no longer valid.' });

  const raw = await request.text();
  if (raw.length > MAX_BODY_LENGTH) return reply(413, { error: 'Request too large.' });
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return reply(400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
  }

  const result = await handleMcpMessage(message, (name, args) => runTool(ctx, userId, name, args));
  return reply(result.status, result.body);
});

/** No server-initiated stream and no sessions to delete. */
export const mcpNotAllowed = httpAction(async () => reply(405, null, { Allow: 'POST' }));
