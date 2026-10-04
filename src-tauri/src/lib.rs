// 子プロセスを起動できないモバイルでは CLI プロバイダーごと除外する
#[cfg(desktop)]
mod cli_provider;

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
        .manage(cli_provider::CliProcesses::default())
        .invoke_handler(tauri::generate_handler![
            cli_provider::cli_generate,
            cli_provider::cli_cancel
        ]);

    builder
        .setup(|_app| {
            // updaterはデスクトップ専用。無条件にチェーンするとAndroidビルドが通らない
            #[cfg(desktop)]
            _app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
