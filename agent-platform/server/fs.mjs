/**
 * Reusable filesystem helpers for email_agent tool handlers.
 * Every function takes/returns plain JSON-serializable values.
 */
import fs from 'fs/promises';
import path from 'path';

export async function readFile(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return { exists: true, content };
  } catch (err) {
    if (err.code === 'ENOENT') return { exists: false, content: '' };
    throw err;
  }
}

export async function writeFile(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
  return { written: true, path: filePath };
}

export async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function copyFile(srcPath, destPath) {
  const src = await readFile(srcPath);
  if (!src.exists) {
    throw new Error(`Source file does not exist: ${srcPath}`);
  }
  return writeFile(destPath, src.content);
}

export async function listDir(dirPath) {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries.map((e) => ({
      name: e.name,
      isDirectory: e.isDirectory(),
      path: path.join(dirPath, e.name),
    }));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}
