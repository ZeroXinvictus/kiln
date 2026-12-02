import fs from 'node:fs';
import { oneLine, plural } from '../util.js';
import { readJobLog, runShell, startJob, stopJob } from '../core/shell.js';
import { isSafeCommand } from './shellsafe.js';
import { ToolError, clipMiddle, optBool, optNum, reqStr, tailLines } from './util.js';
import type { Tool } from './types.js';

const MAX_MODEL_OUTPUT = 30_000;

export const bashTool: Tool = {
  name: 'bash',
  label: 'run',
  description:
    'Run a shell command in the working directory and return its combined output and exit code. The working directory persists between calls. ' +
    'Commands cannot read from stdin. Use background=true for long-running processes such as dev servers, then inspect them with the job tool. ' +
    'Prefer the dedicated read, grep, glob and edit tools over cat, grep, find and sed.',
  schema: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'The command to run' },
      timeout: { type: 'integer', description: 'Timeout in seconds (default 120, max 600)' },
      background: { type: 'boolean', description: 'Start the command detached and return a job id immediately' },
    },
    required: ['command'],
  },
  access: (input) => {
    const command = reqStr(input, 'command');
    return { kind: 'exec', subject: command, safe: !optBool(input, 'background') && isSafeCommand(command) };
  },
  describe: (input) => oneLine(reqStr(input, 'command'), 90),
  async run(input, ctx) {
    const command = reqStr(input, 'command');
    if (optBool(input, 'background')) {
      const job = startJob(command, ctx.state);
      await new Promise((r) => setTimeout(r, 600));
      const early = readJobLog(job, 2000).trim();
      return {
        text: `started job ${job.id} (pid ${job.pid})${job.exited ? ` which already exited with code ${job.code}` : ''}\n${early ? 'initial output:\n' + early : ''}`.trim(),
        summary: `job ${job.id}`,
        body: early ? tailLines(early, 4) : undefined,
      };
    }
    const timeout = Math.min(600, Math.max(1, optNum(input, 'timeout') ?? 120)) * 1000;
 const t0 = Date.now();
    const res = await runShell(command, {
      cwd: ctx.state.cwd,
      timeoutMs: timeout,
      signal: ctx.signal,
      onLine: (line) => ctx.progress(line),
    });
 const ms = Date.now() - t0;
    if (res.cwd && res.cwd !== ctx.state.cwd && fs.existsSync(res.cwd)) ctx.state.cwd = res.cwd;
    const lines = res.output === '' ? 0 : res.output.split('\n').length;
    let footer: string;
    if (res.aborted) footer = 'command was interrupted';
    else if (res.timedOut) footer = `command timed out after ${timeout / 1000}s and was killed`;
    else footer = `exit code ${res.code ?? 'unknown'}`;
    const text = (res.output ? clipMiddle(res.output, MAX_MODEL_OUTPUT) + '\n\n' : '(no output)\n\n') + footer;
    const failed = res.aborted || res.timedOut || res.code !== 0;
    return {
      text,
      isError: failed,
      summary: res.aborted ? 'interrupted' : res.timedOut ? 'timed out' : `exit ${res.code}${lines ? ` · ${plural(lines, 'line')}` : ''}`,
 meta: `${res.aborted ? 'interrupted' : res.timedOut ? 'timed out' : (ms >= 1000 ? (ms / 1000).toFixed(1) + 's' : ms + 'ms')}`,
      body: res.output ? tailLines(res.output, failed ? 12 : 6) : undefined,
    };
  },
};

export const jobTool: Tool = {
  name: 'job',
  label: 'job',
  description: 'Inspect or stop background jobs started with bash background=true. Actions: list, output (recent log), kill.',
  schema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['list', 'output', 'kill'] },
      id: { type: 'integer', description: 'Job id for output and kill' },
      tail: { type: 'integer', description: 'Number of trailing lines for output (default 60)' },
    },
    required: ['action'],
  },
  access: (input) => ({ kind: input.action === 'kill' ? 'exec' : 'meta', subject: `job ${String(input.action)}` }),
  describe: (input) => `${String(input.action)}${input.id !== undefined ? ' ' + String(input.id) : ''}`,
  async run(input, ctx) {
    const action = reqStr(input, 'action');
    if (action === 'list') {
      const jobs = [...ctx.state.jobs.values()];
      if (jobs.length === 0) return { text: 'no background jobs', summary: 'none' };
      const text = jobs
        .map((j) => `${j.id}\t${j.exited ? `exited(${j.code})` : 'running'}\tpid ${j.pid}\t${oneLine(j.command, 80)}`)
        .join('\n');
      return { text, summary: plural(jobs.length, 'job') };
    }
    const id = optNum(input, 'id');
    const job = id === undefined ? undefined : ctx.state.jobs.get(id);
    if (!job) throw new ToolError(`no job with id ${String(input.id)}`);
    if (action === 'kill') {
      stopJob(job);
      return { text: `sent SIGTERM to job ${job.id}`, summary: `job ${job.id} stopped` };
    }
    const tail = Math.max(1, optNum(input, 'tail') ?? 60);
    const log = readJobLog(job, 60_000);
    const lines = tailLines(log, tail).join('\n');
    return {
      text: `${job.exited ? `exited with code ${job.code}` : 'still running'}\n${lines || '(no output yet)'}`,
      summary: job.exited ? `exited ${job.code}` : 'running',
    };
  },
};
