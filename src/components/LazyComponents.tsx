/**
 * 遅延読み込みコンポーネント定義
 * 
 * 大きなコンポーネントを遅延読み込みすることで、
 * 初期ロード時間とメモリ使用量を削減します。
 */

import React from 'react';
import { withSuspense } from './withSuspense';

// ステップコンポーネントの遅延読み込み
export const LazyCharacterStep = React.lazy(() => import('./steps/CharacterStep').then(m => ({ default: m.CharacterStep })));
export const LazyPlotStep1 = React.lazy(() => import('./steps/PlotStep1').then(m => ({ default: m.PlotStep1 })));
export const LazyPlotStep2 = React.lazy(() => import('./steps/PlotStep2').then(m => ({ default: m.PlotStep2 })));
export const LazySynopsisStep = React.lazy(() => import('./steps/SynopsisStep').then(m => ({ default: m.SynopsisStep })));
export const LazyChapterStep = React.lazy(() => import('./steps/ChapterStep').then(m => ({ default: m.ChapterStep })));
export const LazyDraftStep = React.lazy(() => import('./steps/DraftStep').then(m => ({ default: m.DraftStep })));
export const LazyReviewStep = React.lazy(() => import('./steps/ReviewStep').then(m => ({ default: m.ReviewStep })));
export const LazyExportStep = React.lazy(() => import('./steps/ExportStep').then(m => ({ default: m.ExportStep })));

// Suspenseラッパー付きステップコンポーネント
export const CharacterStepWithSuspense = withSuspense(LazyCharacterStep, { stepName: 'キャラクター設定' });
export const PlotStep1WithSuspense = withSuspense(LazyPlotStep1, { stepName: 'プロット（基本設定）' });
export const PlotStep2WithSuspense = withSuspense(LazyPlotStep2, { stepName: 'プロット（構成）' });
// 新UIの構成の駅（ビート盤）
export const LazyPlotStation = React.lazy(() => import('./station/PlotBoard').then(m => ({ default: m.PlotStation })));
export const PlotStationWithSuspense = withSuspense(LazyPlotStation, { stepName: '構成' });
// 新UIのあらすじの駅（段落レール）
export const LazyCastStation = React.lazy(() => import('./station/CastBoard').then(m => ({ default: m.CastStation })));
export const CastStationWithSuspense = withSuspense(LazyCastStation, { stepName: 'キャラクター' });
export const LazySeedStation = React.lazy(() => import('./station/SeedBoard').then(m => ({ default: m.SeedStation })));
export const SeedStationWithSuspense = withSuspense(LazySeedStation, { stepName: '物語の種' });
export const LazyReviewStation = React.lazy(() => import('./station/ReviewBoard').then(m => ({ default: m.ReviewStation })));
export const ReviewStationWithSuspense = withSuspense(LazyReviewStation, { stepName: '分析' });
export const LazyExportStation = React.lazy(() => import('./station/ExportBoard').then(m => ({ default: m.ExportStation })));
export const ExportStationWithSuspense = withSuspense(LazyExportStation, { stepName: '書き出し' });
export const LazySynopsisStation = React.lazy(() => import('./station/SynopsisRail').then(m => ({ default: m.SynopsisStation })));
export const SynopsisStationWithSuspense = withSuspense(LazySynopsisStation, { stepName: 'あらすじ' });
export const SynopsisStepWithSuspense = withSuspense(LazySynopsisStep, { stepName: 'あらすじ' });
export const ChapterStepWithSuspense = withSuspense(LazyChapterStep, { stepName: '章構成' });
export const DraftStepWithSuspense = withSuspense(LazyDraftStep, { stepName: '執筆' });
export const ReviewStepWithSuspense = withSuspense(LazyReviewStep, { stepName: 'レビュー' });
export const ExportStepWithSuspense = withSuspense(LazyExportStep, { stepName: 'エクスポート' });
