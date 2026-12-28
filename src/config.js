import os from 'node:os';
import path from 'node:path';

const int = (v, d) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);

// A relative path (PROJECTS_DIR=..) says nothing about the real location.
const hostDir = (v) => { const p = (v || '').replace(/\\/g, '/'); return /^([a-z]:)?\//i.test(p) ? p : ''; };

const port = int(process.env.PORT, 7171);

export const config = {
  port,
  host: process.env.HOST || '127.0.0.1',
  projectsDir: path.resolve(process.env.PROJECTS_ROOT || os.homedir()),
  // Where that folder is on the user's own computer, so the page can show and accept real paths.
  hostRoot: hostDir(process.env.PROJECTS_HOST ?? process.env.PROJECTS_ROOT ?? os.homedir()),
  hostHome: hostDir(process.env.HOST_HOME ?? process.env.HOME ?? os.homedir()),
  dataDir: path.resolve(process.env.DATA_DIR || path.join(os.homedir(), '.fathom')),
  workers: int(process.env.WORKERS, Math.max(1, Math.min(8, os.availableParallelism() - 1))),
};
