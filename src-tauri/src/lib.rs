mod config;
mod dap;
mod discord;
mod fs_ops;
#[path = "git_native.rs"] mod git;
mod lsp;
mod process;
mod projects;
mod pty;
mod replace;
mod workspace;
mod tool_discovery;

use tauri::Manager;

pub fn run() {
    // Avoid GBM buffer creation failures on some Linux/Wayland setups.
    std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    std::env::set_var("GDK_BACKEND", "x11,wayland");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(pty::PtyState::default())
        .manage(process::ProcState::default())
        .manage(lsp::LspState::default())
        .manage(dap::DapState::default())
        .manage(discord::DiscordState::default())
        .manage(git::GitHubAuthState::default())
        .manage(fs_ops::SearchIndexState::default())
        .manage(workspace::WorkspaceWatchState::default())
        .setup(|app| {
            if let Err(err) = config::init(app.handle()) {
                eprintln!("ZenIDE config initialization failed: {err}");
            }
            let discord_config = app.try_state::<config::ConfigState>()
                .map(|state| state.config.lock().unwrap().discord.clone())
                .unwrap_or_default();
            discord::start(app.state::<discord::DiscordState>().inner(), &discord_config);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            config::get_config,
            config::get_config_path,
            config::save_config,
            config::reload_config,
            discord::discord_update,
            fs_ops::list_dir,
            fs_ops::read_file,
            fs_ops::read_image,
            fs_ops::write_file,
            fs_ops::create_file,
            fs_ops::create_dir,
            fs_ops::rename_path,
            fs_ops::copy_path,
            fs_ops::delete_path,
            fs_ops::stash_path,
            fs_ops::restore_stashed_path,
            fs_ops::path_exists,
            fs_ops::home_dir,
            workspace::watch_workspace,
            fs_ops::search_files,
            fs_ops::search_in_files,
            replace::replace_in_files,
            projects::detect_project,
            projects::create_project,
            projects::create_venv,
            process::run_process,
            process::kill_process,
            process::run_capture,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            tool_discovery::discover_language_server,
            dap::dap_start,
            dap::dap_send,
            dap::dap_stop,
            git::git_status,
            git::git_file_head,
            git::git_diff,
            git::git_log,
            git::git_commit,
            git::git_push,
            git::git_pull,
            git::git_branches,
            git::git_checkout,
            git::git_create_branch,
            git::git_init,
            git::git_set_remote,
            git::git_remote_url,
            git::github_connect,
            git::github_status,
            git::github_disconnect,
        ])
        .build(tauri::generate_context!())
        .expect("error while building ZenIDE");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            discord::shutdown(handle.state::<discord::DiscordState>().inner());
            lsp::shutdown(handle);
            dap::shutdown(handle);
            pty::shutdown(handle);
            process::shutdown(handle);
        }
    });
}
