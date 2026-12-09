//! 実行中リクエストの中断口。キーはフロントが発行する requestId。
//!
//! フロントの中断（AbortSignal）は、Rust 側が中断口を登録する前に届くことがある
//! （invoke の直後に中断された場合）。そのまま捨てると中断が効かず、利用枠を最後まで使ってしまう。
//! 登録前に届いた中断は控えておき、登録した時点で中断済みとして扱う。

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

use tokio::sync::oneshot;

/// 登録前に届いた中断を控えておく件数。終了後に届いた中断も控えに入るため上限を設ける
const EARLY_CANCEL_LIMIT: usize = 64;

#[derive(Default)]
pub struct CancelRegistry(Mutex<Inner>);

#[derive(Default)]
struct Inner {
    senders: HashMap<String, oneshot::Sender<()>>,
    early: VecDeque<String>,
}

impl CancelRegistry {
    /// 中断口を登録し、中断を待つ受け口を返す。既に中断が届いていれば、受け口はすぐに完了する
    pub fn register(&self, request_id: &str) -> oneshot::Receiver<()> {
        let (tx, rx) = oneshot::channel();
        let mut inner = self.0.lock().unwrap();
        if let Some(pos) = inner.early.iter().position(|id| id == request_id) {
            inner.early.remove(pos);
            let _ = tx.send(());
        } else {
            inner.senders.insert(request_id.to_string(), tx);
        }
        rx
    }

    pub fn unregister(&self, request_id: &str) {
        self.0.lock().unwrap().senders.remove(request_id);
    }

    pub fn cancel(&self, request_id: &str) {
        let mut inner = self.0.lock().unwrap();
        if let Some(tx) = inner.senders.remove(request_id) {
            let _ = tx.send(());
            return;
        }
        if inner.early.len() >= EARLY_CANCEL_LIMIT {
            inner.early.pop_front();
        }
        inner.early.push_back(request_id.to_string());
    }

    /// 登録中のものをすべて中断する（ログアウト時に実行中の生成を止めるため）
    pub fn cancel_all(&self) {
        for (_, tx) in self.0.lock().unwrap().senders.drain() {
            let _ = tx.send(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn cancel_after_register_is_delivered() {
        let registry = CancelRegistry::default();
        let rx = registry.register("a");
        registry.cancel("a");
        assert!(rx.await.is_ok());
    }

    #[tokio::test]
    async fn cancel_before_register_is_not_lost() {
        let registry = CancelRegistry::default();
        registry.cancel("a");
        let rx = registry.register("a");
        assert!(rx.await.is_ok());
        // 控えは1回使えば消える
        let mut again = registry.register("a");
        assert!(again.try_recv().is_err());
    }

    #[test]
    fn early_cancels_are_bounded() {
        let registry = CancelRegistry::default();
        for i in 0..(EARLY_CANCEL_LIMIT + 10) {
            registry.cancel(&format!("id-{i}"));
        }
        assert_eq!(registry.0.lock().unwrap().early.len(), EARLY_CANCEL_LIMIT);
    }
}
