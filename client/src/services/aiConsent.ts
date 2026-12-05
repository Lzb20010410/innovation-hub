import { Modal } from 'antd';
import { aiAPI } from './api';
import type { AIConsent } from './api';

export async function requestAIConsent(description: string): Promise<AIConsent | undefined> {
  let status;
  try {
    status = (await aiAPI.getStatus()).data;
  } catch {
    throw new Error('无法确认 AI 服务状态，请稍后重试。尚未发送任何内容至外部 AI 服务。');
  }

  if (!status?.enabled || status.mode === 'disabled') {
    throw new Error('AI 功能尚未启用，请联系管理员。');
  }
  if (status.mode === 'local') return { allowExternal: false };
  if (status.mode !== 'real' || !status.endpoint || !status.model || typeof status.configuration !== 'string' || !/^[a-f0-9]{64}$/.test(status.configuration)) {
    throw new Error('AI 服务配置不完整，无法确认外部接收方，请联系管理员。');
  }

  let origin: string;
  try {
    const endpoint = new URL(status.endpoint);
    if (!['https:', 'http:'].includes(endpoint.protocol)) throw new Error('Invalid protocol');
    origin = endpoint.origin;
  } catch {
    throw new Error('AI 服务地址无效，无法确认外部接收方，请联系管理员。');
  }

  return new Promise(resolve => {
    Modal.confirm({
      title: '确认向外部 AI 服务发送内容？',
      content: `本次将发送以下字段至外部 AI 服务：${description}。接收方：${origin}；模型：${status.model}。请勿发送公司机密、商业秘密或个人数据。仅在确认这些内容可以对外提供时继续；取消将不会发送。`,
      okText: '同意并发送',
      cancelText: '取消，不发送',
      autoFocusButton: 'cancel',
      onOk: () => { resolve({ allowExternal: true, configuration: status.configuration! }); },
      onCancel: () => { resolve(undefined); },
    });
  });
}
