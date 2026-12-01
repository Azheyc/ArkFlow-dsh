import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { readPrimaryRuntime, workspaceDependencyPaths } from '@deepseek-ai/dsh-tool-workspace-dependencies'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'

export const name = 'novaflow-jianying-draft'
export const inject = ['tools', 'subprocess', 'sandbox', 'sandboxPolicy']

const worker = fileURLToPath(new URL('./create-draft.py', import.meta.url))
const clips = description => ({
  type: 'array', description,
  items: { type: 'object', additionalProperties: false, properties: {
    path: { type: 'string', required: true, description: 'Local file path, absolute or relative to the conversation workspace.' },
    sourceStartMs: { type: 'integer', description: 'Non-negative start offset in the source file. Omit to start from the beginning.' },
    durationMs: { type: 'integer', description: 'Positive duration on the timeline. Omit for the rest of a video or audio clip, or for 3 seconds for a still image.' },
  } },
})

class JianyingDraftError extends HarnessError {}

async function bundledPython() {
  const root = process.env.DSH_PRIMARY_RUNTIME
  if (!root) throw new JianyingDraftError('剪映草稿需要 NovaFlow 客户端随包的 Python 运行时。', 'JIANYING_RUNTIME_UNAVAILABLE')
  try {
    const manifest = await readPrimaryRuntime(root)
    if (!manifest.pythonPackages.pyJianYingDraft) throw new Error('pyJianYingDraft is missing from the runtime manifest')
    return workspaceDependencyPaths(root, manifest).python
  } catch (cause) {
    throw new JianyingDraftError('剪映草稿运行时不完整，请更新 NovaFlow 客户端。', 'JIANYING_RUNTIME_UNAVAILABLE', { cause })
  }
}

/** Register the draft generator through the session's normal tool and subprocess policies. */
export function apply(ctx) {
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'jianying_create_draft',
    description: 'Create a new editable 剪映专业版 draft using pyJianYingDraft. Arrange local media on the timeline and optionally import SRT subtitles. Existing drafts are protected from overwrite. This tool writes a draft folder for the user to open in 剪映; it does not launch the editor, edit existing projects, or export video.',
    parameters: {
      draftName: { type: 'string', required: true, description: 'New project folder name, without any path separators.' },
      outputDirectory: { type: 'string', description: 'Existing local directory to receive the new draft folder. Defaults to the conversation workspace. Use the 剪映 draft root only when requested by the user.' },
      width: { type: 'integer', required: true, description: 'Positive canvas width in pixels.' },
      height: { type: 'integer', required: true, description: 'Positive canvas height in pixels.' },
      fps: { type: 'integer', description: 'Positive frames per second. Defaults to 30.' },
      visualClips: clips('Videos and still images in playback order on the main track, starting at time zero.'),
      audioClips: clips('Audio files in playback order on a separate track, starting at time zero.'),
      subtitlePath: { type: 'string', description: 'Path to a local UTF-8 SRT subtitle file. The tool keeps the cue timings on a separate text track.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: {
        draftDirectory: { type: 'string', required: true },
        draftContent: { type: 'string', required: true },
        durationMs: { type: 'number', required: true },
      } },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const draftName = args.draftName.trim()
      if (!draftName || /[. ]$|[<>:"/\\|?*\x00-\x1f]/u.test(draftName)
        || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(draftName)) {
        throw new ToolArgsError(['draftName must be a valid Windows and macOS folder name'])
      }
      if (!args.visualClips?.length && !args.audioClips?.length && !args.subtitlePath) {
        throw new ToolArgsError(['Provide at least one visual clip, audio clip, or SRT subtitle file'])
      }
      if (![args.width, args.height, args.fps ?? 30].every(value => Number.isSafeInteger(value) && value > 0)) {
        throw new ToolArgsError(['width, height and fps must be positive integers'])
      }
      for (const clip of [...(args.visualClips ?? []), ...(args.audioClips ?? [])]) {
        const start = clip.sourceStartMs ?? 0
        const duration = clip.durationMs ?? 1
        if (!clip.path.trim() || !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(duration) || duration <= 0) {
          throw new ToolArgsError(['Each clip needs a file path, a non-negative sourceStartMs and a positive durationMs when specified'])
        }
      }

      const policy = ctx.sandboxPolicy.resolve({ session: exec.agent?.session })
      if (policy.mode === 'read-only') {
        throw new JianyingDraftError('当前会话为只读模式。生成草稿需要在有写入权限的会话中运行。', 'JIANYING_WRITE_DENIED')
      }
      const cwd = policy.workspaceRoot
      const destination = resolve(cwd, args.outputDirectory ?? '.')
      const python = await bundledPython()
      exec.signal.throwIfAborted()
      const argv = [python, '-I', '-B', '-X', 'utf8', worker]
      const command = policy.mode === 'danger-full-access' ? argv : (await ctx.sandbox.confine(argv, policy, exec.signal)).argv
      const draft = { ...args, draftName, outputDirectory: destination }
      const child = ctx.subprocess.spawn({ argv: command, cwd, graceMs: 1000, signal: exec.signal,
        stdio: { stdin: { data: JSON.stringify(draft) }, stdout: { maxBytes: 16_384 }, stderr: { maxBytes: 8192 } },
      })
      let result
      try { result = await child.done }
      catch (cause) {
        exec.signal.throwIfAborted()
        throw new JianyingDraftError('无法启动剪映草稿生成器。', 'JIANYING_RUNTIME_UNAVAILABLE', { cause })
      }
      exec.signal.throwIfAborted()
      if (result.exitCode !== 0) {
        const diagnostic = child.collected.stderr.readFrom(0).text.trim()
        throw new JianyingDraftError(diagnostic || '剪映草稿生成器未完成。', 'JIANYING_DRAFT_FAILED')
      }
      const { durationMs } = JSON.parse(child.collected.stdout.readFrom(0).text)
      const draftDirectory = resolve(destination, draftName)
      return { draftDirectory, draftContent: resolve(draftDirectory, 'draft_content.json'), durationMs }
    },
  })), 'register 剪映草稿 tool')
}
