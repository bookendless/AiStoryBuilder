// サブスク枠プロバイダーの中断口（cli_provider・chatgpt_plan で共用）
#[cfg(desktop)]
mod cancel_registry;
// 子プロセスを起動できないモバイルでは CLI プロバイダーごと除外する
#[cfg(desktop)]
mod cli_provider;
// ChatGPT プランの利用枠（Sign in with ChatGPT）。ログインに 127.0.0.1 の待ち受けとブラウザ起動を使うため当面デスクトップのみ
#[cfg(desktop)]
mod chatgpt_plan;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::default().build());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_opener::init())
        .manage(cli_provider::CliProcesses::default())
        .manage(chatgpt_plan::ChatGptPlan::default())
        .invoke_handler(tauri::generate_handler![
            cli_provider::cli_generate,
            cli_provider::cli_cancel,
            cli_provider::cli_aux,
            chatgpt_plan::chatgpt_sign_in,
            chatgpt_plan::chatgpt_status,
            chatgpt_plan::chatgpt_sign_out,
            chatgpt_plan::chatgpt_reset_registration,
            chatgpt_plan::chatgpt_open_manage_usage,
            chatgpt_plan::chatgpt_list_models,
            chatgpt_plan::chatgpt_generate,
            chatgpt_plan::chatgpt_cancel
        ]);

    builder
        .setup(|_app| {
            // updaterはデスクトップ専用。無条件にチェーンするとAndroidビルドが通らない
            #[cfg(desktop)]
            {
                _app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
                // 強制終了で消し損ねたシステムプロンプト（本文を含む）を片付ける
                cli_provider::remove_stale_prompt_files();
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
