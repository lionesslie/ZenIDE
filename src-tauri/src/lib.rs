mod config;
mod dap;
mod discord;
mod fs_ops;
#[path = "git_native.rs"]
mod git;
mod language_core;
mod languages;
mod lsp;
mod open_paths;
mod open_paths_core;
mod process;
mod program_discovery;
mod projects;
mod pty;
mod replace;
mod tool_discovery;
mod workspace;

use tauri::Manager;

pub fn run() {
    // Avoid GBM buffer creation failures on some Linux/Wayland setups.
    std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    std::env::set_var("GDK_BACKEND", "x11,wayland");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open_paths::enqueue(app, args.into_iter().skip(1), std::path::Path::new(&cwd));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(open_paths::OpenPaths::default())
        .manage(pty::PtyState::default())
        .manage(process::ProcState::default())
        .manage(lsp::LspState::default())
        .manage(dap::DapState::default())
        .manage(discord::DiscordState::default())
        .manage(git::GitHubAuthState::default())
        .manage(fs_ops::SearchIndexState::default())
        .manage(workspace::WorkspaceWatchState::default())
        .setup(|app| {
            open_paths::enqueue(
                app.handle(),
                std::env::args().skip(1),
                &std::env::current_dir().unwrap_or_default(),
            );
            if let Err(err) = config::init(app.handle()) {
                eprintln!("ZenIDE config initialization failed: {err}");
            }
            discord::start(app.state::<discord::DiscordState>().inner());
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
            fs_ops::reveal_path,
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
            pty::pty_shells,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            languages::detect_language,
            open_paths::take_open_paths,
            tool_discovery::resolve_language_server,
            tool_discovery::scan_language_servers,
            tool_discovery::install_language_server,
            tool_discovery::open_server_guide,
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
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &event {
            let paths = urls
                .iter()
                .filter_map(|url| url.to_file_path().ok())
                .map(|path| path.to_string_lossy().into_owned());
            open_paths::enqueue(handle, paths, &std::env::current_dir().unwrap_or_default());
        }
        if let tauri::RunEvent::Exit = event {
            discord::shutdown(handle.state::<discord::DiscordState>().inner());
            lsp::shutdown(handle);
            dap::shutdown(handle);
            pty::shutdown(handle);
            process::shutdown(handle);
        }
    });
}
