import React from 'react';
import type { AISettings } from '../../types/ai';
import { AI_PROVIDERS, findModel } from '../../services/providers';
import { resolveAudioRoute, TRANSCRIBERS, TranscriberId } from '../../services/storyMediaService';

interface AudioRouteNoticeProps {
  settings: AISettings;
  transcriber: TranscriberId | '';
  onTranscriberChange: (id: TranscriberId | '') => void;
  disabled?: boolean;
}

/** 選択中のモデルで音声がどう扱われるかを示し、必要なら文字起こし先を選んでもらう */
export const AudioRouteNotice: React.FC<AudioRouteNoticeProps> = ({ settings, transcriber, onTranscriberChange, disabled }) => {
  const route = resolveAudioRoute(settings);
  const providerName = AI_PROVIDERS.find(p => p.id === settings.provider)?.name ?? settings.provider;
  const modelName = findModel(settings.provider, settings.model)?.name ?? settings.model;
  const current = `${providerName}${modelName && modelName !== providerName ? `（${modelName}）` : ''}`;

  if (route.kind === 'direct') {
    return <p className="text-xs">使用するAI: {current}。音声を直接聴いて分析します。</p>;
  }
  if (route.kind === 'transcribe') {
    return (
      <p className="text-xs">
        使用するAI: {current}。音声を文字起こししてから物語を作るため、AIを2回使います。声の調子や音楽は伝わりません。
      </p>
    );
  }
  return (
    <div className="text-xs space-y-2">
      <p>
        使用するAI: {current}。音声を直接聴けないため、別のAIで文字起こししてから物語を作ります。声の調子や音楽は伝わりません。
      </p>
      {route.candidates.length > 0 ? (
        <>
          <label className="block">
            <span className="font-medium">文字起こしに使うAI</span>
            <select
              value={transcriber}
              onChange={(e) => onTranscriberChange(e.target.value as TranscriberId | '')}
              disabled={disabled}
              className="mt-1 block w-full p-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white disabled:opacity-50"
            >
              <option value="">選んでください</option>
              {TRANSCRIBERS.filter(t => route.candidates.includes(t.id)).map(t => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
          <p>音声ファイルは選んだAIへ送信され、そのAPIキーに料金がかかります。</p>
        </>
      ) : (
        <p className="font-medium">
          文字起こしには OpenAI・Gemini・Grok いずれかのAPIキーが必要です。AI設定で登録してください。
        </p>
      )}
    </div>
  );
};
