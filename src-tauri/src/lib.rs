mod config;
mod discord;
mod fs_ops;
#[path = "git_native.rs"]
mod git;
mod languages;
mod launcher_projects;
mod lifecycle;
mod lsp;
mod open_paths;
mod process;
mod project_templates;
mod projects;
mod pty;
mod tool_discovery;
mod updates;

// Related services retain their crate-level module names after consolidation.
pub(crate) use config::storage;
pub(crate) use fs_ops::replace;
pub(crate) use fs_ops::workspace;
pub(crate) use languages::language_core;
pub(crate) use lsp::dap;
pub(crate) use open_paths::open_paths_core;
pub(crate) use tool_discovery::program_discovery;

use tauri::Manager;

pub fn run() {
    // Avoid GBM buffer creation failures on some Linux/Wayland setups.
    std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    std::env::set_var("GDK_BACKEND", "x11,wayland");
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("--write-update-manifest") {
        let result = args
            .get(1)
            .ok_or_else(|| "Provide the signed installer or AppImage path.".to_string())
            .and_then(|artifact| {
                updates::write_manifest(
                    std::path::Path::new(artifact),
                    args.get(2).map(String::as_str),
                    args.get(3).map(String::as_str).unwrap_or("stable"),
                )
            });
        if let Err(error) = result {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }
    let startup = lifecycle::parse(&args, &std::env::current_dir().unwrap_or_default());
    let mut context = tauri::generate_context!();
    if let Some(profile) = storage::dev_profile() {
        for window in &mut context.config_mut().app.windows {
            window.data_directory = Some(profile.join("webview"));
        }
    }
    let updater = context
        .config_mut()
        .plugins
        .0
        .entry("updater".into())
        .or_insert_with(|| serde_json::json!({}));
    updater["pubkey"] = serde_json::json!(include_str!("../updater.pub").trim());
    let mut builder = tauri::Builder::default();
    if startup.launcher {
        let window = &mut context.config_mut().app.windows[0];
        window.width = 1000.0;
        window.height = 680.0;
        window.min_width = Some(780.0);
        window.min_height = Some(540.0);
        window.title = "ZenIDE — Projects".into();
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            lifecycle::acknowledge_existing(
                app,
                &args.into_iter().skip(1).collect::<Vec<_>>(),
                std::path::Path::new(&cwd),
            );
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_updater::Builder::new()
                .pubkey(include_str!("../updater.pub").trim())
                .build(),
        )
        .manage(lifecycle::Lifecycle::new(startup))
        .manage(project_templates::CloneState::default())
        .manage(updates::UpdateState::default())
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
            lifecycle::register(&app.state::<lifecycle::Lifecycle>())
                .map_err(std::io::Error::other)?;
            let files = app.state::<lifecycle::Lifecycle>().startup.files.clone();
            open_paths::enqueue(
                app.handle(),
                files,
                &std::env::current_dir().unwrap_or_default(),
            );
            config::init(app.handle()).map_err(std::io::Error::other)?;
            discord::start(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            config::get_config,
            config::get_config_path,
            config::save_config,
            config::reload_config,
            discord::discord_update,
            discord::discord_status,
            lifecycle::startup_context,
            lifecycle::launcher_ready,
            lifecycle::ide_ready,
            lifecycle::ide_init_failed,
            lifecycle::launch_project,
            lifecycle::close_project,
            launcher_projects::launcher_projects,
            launcher_projects::launcher_pin_project,
            launcher_projects::launcher_remove_project,
            launcher_projects::launcher_discover_projects,
            launcher_projects::launcher_import_projects,
            project_templates::project_templates,
            project_templates::project_tools,
            project_templates::open_tool_guide,
            project_templates::launcher_create_project,
            project_templates::launcher_clone_project,
            project_templates::cancel_clone,
            updates::check_updates,
            updates::install_update,
            updates::update_preferences,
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
        .on_window_event(lifecycle::handle_close)
        .build(context)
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
            discord::shutdown(handle);
            lifecycle::unregister(&handle.state::<lifecycle::Lifecycle>());
            lsp::shutdown(handle);
            dap::shutdown(handle);
            pty::shutdown(handle);
            process::shutdown(handle);
        }
    });
}
