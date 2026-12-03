import { loadEnvFiles, loadProjectEnv } from '@expo/env';
import { parse as parseDotenv } from 'dotenv';
import * as fs from 'fs-extra';
import path from 'path';

import Log from '../log';

export const SIMULATOR_DOTENV_FILE_NAME = '.env.eas-simulator';
export const EAS_SIMULATOR_SESSION_ID = 'EAS_SIMULATOR_SESSION_ID';
// Written for sessions started with `--egress local`; read by `eas simulator:egress`.
export const EAS_SIMULATOR_EGRESS_URL = 'EAS_SIMULATOR_EGRESS_URL';
export const EAS_SIMULATOR_EGRESS_TOKEN = 'EAS_SIMULATOR_EGRESS_TOKEN';
export const EAS_SIMULATOR_EGRESS_FINGERPRINT = 'EAS_SIMULATOR_EGRESS_FINGERPRINT';
export const EAS_SIMULATOR_EGRESS_PORT = 'EAS_SIMULATOR_EGRESS_PORT';
// Comma-separated host:port destinations from `--egress-allow`.
export const EAS_SIMULATOR_EGRESS_ALLOW = 'EAS_SIMULATOR_EGRESS_ALLOW';
// "android" or "ios"; older sessions without it are iOS.
export const EAS_SIMULATOR_EGRESS_PLATFORM = 'EAS_SIMULATOR_EGRESS_PLATFORM';
// Written for local sessions started with `--local`.
export const EAS_SIMULATOR_LOCAL_PLATFORM = 'EAS_SIMULATOR_LOCAL_PLATFORM';
export const EAS_SIMULATOR_LOCAL_DEVICE_ID = 'EAS_SIMULATOR_LOCAL_DEVICE_ID';
export const EAS_SIMULATOR_LOCAL_DEVICE_NAME = 'EAS_SIMULATOR_LOCAL_DEVICE_NAME';
export const EAS_SIMULATOR_LOCAL_BOOTED_BY_START = 'EAS_SIMULATOR_LOCAL_BOOTED_BY_START';
export const EAS_SIMULATOR_LOCAL_APP_ID = 'EAS_SIMULATOR_LOCAL_APP_ID';
export const AGENT_DEVICE_CONFIG = 'AGENT_DEVICE_CONFIG';
export const AGENT_DEVICE_SESSION = 'AGENT_DEVICE_SESSION';

/** Keys that only a local session writes. A remote session clears them. */
export const LOCAL_SESSION_ENV_KEYS = [
  EAS_SIMULATOR_LOCAL_PLATFORM,
  EAS_SIMULATOR_LOCAL_DEVICE_ID,
  EAS_SIMULATOR_LOCAL_DEVICE_NAME,
  EAS_SIMULATOR_LOCAL_BOOTED_BY_START,
  EAS_SIMULATOR_LOCAL_APP_ID,
] as const;

/**
 * agent-device keys that a local session sets. A remote session leaves them as the user set them,
 * because a remote agent-device connection can need the user's own AGENT_DEVICE_SESSION.
 */
export const LOCAL_AGENT_DEVICE_ENV_KEYS = [AGENT_DEVICE_CONFIG, AGENT_DEVICE_SESSION] as const;

export const SIMULATOR_DOTENV_FILE_HEADER =
  '# Do not commit this file.\n# Do not modify these values manually. They are managed by eas-cli.\n# It holds configuration only for the current simulator session.\n\n';

export function getSimulatorEnvFilePath(projectDir: string): string {
  return path.join(projectDir, SIMULATOR_DOTENV_FILE_NAME);
}

export async function loadSimulatorEnvAsync(projectDir: string): Promise<void> {
  const simulatorDotenvFilePath = getSimulatorEnvFilePath(projectDir);

  loadProjectEnv(projectDir, { silent: true });
  try {
    const simulatorEnv = parseDotenv(await fs.readFile(simulatorDotenvFilePath, 'utf8'));
    if (simulatorEnv[EAS_SIMULATOR_SESSION_ID] || simulatorEnv[EAS_SIMULATOR_EGRESS_URL]) {
      // loadEnvFiles never replaces existing variables, even with force: true.
      // Keep this session's credentials and destination policy together rather
      // than combining them with values exported for an older session.
      for (const key of [
        EAS_SIMULATOR_SESSION_ID,
        'AGENT_DEVICE_DAEMON_BASE_URL',
        'AGENT_DEVICE_DAEMON_AUTH_TOKEN',
        'ARGENT_TOOLS_URL',
        'ARGENT_AUTH_TOKEN',
        'APPIUM_URL',
        'APPIUM_CAPS',
        EAS_SIMULATOR_EGRESS_URL,
        EAS_SIMULATOR_EGRESS_TOKEN,
        EAS_SIMULATOR_EGRESS_FINGERPRINT,
        EAS_SIMULATOR_EGRESS_PORT,
        EAS_SIMULATOR_EGRESS_PLATFORM,
        ...LOCAL_SESSION_ENV_KEYS,
      ]) {
        if (simulatorEnv[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = simulatorEnv[key];
        }
      }
      process.env[EAS_SIMULATOR_EGRESS_ALLOW] = simulatorEnv[EAS_SIMULATOR_EGRESS_ALLOW] ?? '';
      for (const key of LOCAL_AGENT_DEVICE_ENV_KEYS) {
        if (simulatorEnv[key] !== undefined) {
          process.env[key] = simulatorEnv[key];
        }
      }
    }
  } catch (err) {
    if (!(typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT')) {
      throw err;
    }
  }
  loadEnvFiles([simulatorDotenvFilePath], { force: true });
}

export async function writeSimulatorEnvAsync(
  projectDir: string,
  environmentVariables: Record<string, string>
): Promise<void> {
  const simulatorDotenvFilePath = getSimulatorEnvFilePath(projectDir);
  const simulatorDotenvContent =
    SIMULATOR_DOTENV_FILE_HEADER +
    Object.entries(environmentVariables)
      .map(([key, value]) => `${key}=${quoteDotenvValue(key, value)}`)
      .join('\n') +
    '\n';

  await fs.writeFile(simulatorDotenvFilePath, simulatorDotenvContent);
}

/**
 * dotenv reads a quoted value up to the next matching quote and keeps the characters inside as
 * they are, except that double quotes expand `\n`. So the value takes the first quote character
 * that it does not contain, and double quotes only when it has no `\n`.
 */
function quoteDotenvValue(key: string, value: string): string {
  for (const quote of ["'", '`']) {
    if (!value.includes(quote)) {
      return `${quote}${value}${quote}`;
    }
  }
  if (!value.includes('"') && !value.includes('\\n')) {
    return `"${value}"`;
  }
  throw new Error(
    `${key} cannot be written to ${SIMULATOR_DOTENV_FILE_NAME}, because its value contains single quotes, double quotes and backticks: ${value}`
  );
}

export async function resetSimulatorEnvAsync(
  projectDir: string,
  expectedDeviceRunSessionId: string
): Promise<void> {
  const simulatorDotenvFilePath = getSimulatorEnvFilePath(projectDir);

  try {
    const currentEnv = parseDotenv(await fs.readFile(simulatorDotenvFilePath, 'utf8'));
    if (currentEnv[EAS_SIMULATOR_SESSION_ID] !== expectedDeviceRunSessionId) {
      // The file was overwritten by a newer simulator session, so it is no longer
      // ours to reset. This is expected when sessions overlap; log at debug level
      // for troubleshooting without surfacing noise during normal use.
      Log.debug(
        `Skipping ${SIMULATOR_DOTENV_FILE_NAME} reset: it belongs to simulator session ${
          currentEnv[EAS_SIMULATOR_SESSION_ID] ?? '(unknown)'
        }, not ${expectedDeviceRunSessionId}.`
      );
      return;
    }
    await fs.writeFile(simulatorDotenvFilePath, SIMULATOR_DOTENV_FILE_HEADER, { flag: 'r+' });
    await fs.truncate(simulatorDotenvFilePath, Buffer.byteLength(SIMULATOR_DOTENV_FILE_HEADER));
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT') {
      return;
    }

    throw err;
  }
}
