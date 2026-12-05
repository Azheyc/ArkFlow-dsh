/** NovaFlow's independent Windows distribution identity and mirrored GitHub release feed. */
import { ARKFLOW_RELEASE_ROOT } from '../src/updates/arkflow-release-roots.mts'

export const NOVAFLOW_APP_ID = 'vip.ycnovaflow.desktop'

/** @param {NodeJS.ProcessEnv} environment Packaging environment. @returns {boolean} Whether this is the NovaFlow distribution. */
export function isNovaFlowDistribution(environment) {
  return environment.DSH_DESKTOP_APP_ID === NOVAFLOW_APP_ID
}

/** @param {NodeJS.ProcessEnv} environment @param {string} version @param {string} os @param {string} arch @param {string} suffix @returns {string} Desktop artifact name without the extension. */
export function desktopDistributionArtifactBase(environment, version, os, arch, suffix) {
  const novaFlow = isNovaFlowDistribution(environment)
  const prefix = novaFlow ? 'ArkFlow' : 'deepseek-harness'
  return `${prefix}-${version}-${os}-${arch}${novaFlow && suffix === '-unsigned' ? '' : suffix}`
}

/** GitHub latest release assets must include both stable.yml and nightly.yml. */
export const NOVAFLOW_UPDATE_URL = `${ARKFLOW_RELEASE_ROOT}latest/download/`
