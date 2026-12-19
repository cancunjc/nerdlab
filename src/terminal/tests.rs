    use super::{ScrollTarget, pages_to_lines, scroll_target, scroll_state_changed};
    use serde_json::{Value, json};

    #[test]
    fn scroll_refreshes_only_when_leaving_or_reaching_end_or_alternate_screen() {
        for (previous, current, changed) in [
            (Some(0), Some(10), true),
            (Some(10), Some(0), true),
            (Some(10), Some(20), false),
            (Some(20), Some(10), false),
            (Some(0), Some(0), false),
            (Some(10), Some(10), false),
            (Some(0), None, true),
            (Some(10), None, true),
            (None, Some(0), true),
            (None, Some(10), true),
            (None, None, false),
        ] {
            assert_eq!(scroll_state_changed(previous, current), changed, "{previous:?} -> {current:?}");
        }
    }

    #[test]
    fn output_turns_preserve_bytes_budget_and_close_order() {
        use crate::hc::Stream;
        use std::time::Duration;

        let (tx, rx) = async_channel::unbounded();
        let payload: Vec<u8> = (0..50_000).map(|n| n as u8).collect();
        for (i, chunk) in payload.chunks(997).enumerate() {
            if i == 1 {
                tx.try_send(Stream::SizeControl { cols: 90, rows: 24, leads: true }).unwrap();
            }
            tx.try_send(Stream::Data(chunk.to_vec())).unwrap();
        }
        tx.try_send(Stream::Closed(json!({"reason": "exited"}))).unwrap();
        drop(tx);
        let first = rx.try_recv().unwrap();
        let mut turn = super::output_turn(first, &rx, Duration::ZERO);
        let Some(Stream::Data(first)) = turn.next() else { panic!("missing first frame") };
        assert!(turn.next().is_none(), "an expired turn must leave queued data for later");
        let mut received = first;
        let mut ended = false;
        while let Ok(first) = rx.try_recv() {
            for item in super::output_turn(first, &rx, Duration::from_secs(1)) {
                match item {
                    Stream::Data(bytes) => {
                        assert!(!ended, "data overtook the close event");
                        received.extend_from_slice(&bytes);
                    }
                    Stream::Closed(why) => {
                        assert_eq!(why["reason"], "exited");
                        assert_eq!(received, payload);
                        ended = true;
                    }
                    Stream::SizeControl { cols: 90, rows: 24, leads: true } => assert_eq!(received.len(), 997),
                    Stream::SizeControl { .. } => panic!("unexpected geometry"),
                    Stream::Lost => panic!("unexpected lost connection"),
                }
            }
        }
        assert!(ended);
        assert!(rx.is_closed() && rx.is_empty());
    }

    #[gpui::test]
    fn terminal_link_scans_keep_peeks_and_verified_joins_ahead_of_missing_paths(cx: &mut gpui::TestAppContext) {
        use super::{LinkTarget, TerminalView};
        use crate::{links, mods};
        use gpui::*;

        let cwd = std::env::temp_dir().join(format!("herdr-terminal-link-scan-{}", std::process::id()));
        let joined = cwd.join("./abc/defg/x.png");
        std::fs::create_dir_all(joined.parent().unwrap()).unwrap();
        std::fs::write(&joined, "").unwrap();
        let view = cx.new(|cx| TerminalView::attach(crate::hc::offline(), "t1".into(), (18, 5), cx));
        view.update(cx, |view, _| {
            view.cwd = Some(cwd.clone());
            view.grid.borrow_mut().vt.write(b"./gone.png\r\npeer.test/t7\r\n  see ./abc/de\r\n  fg/x.png ok");
            let hit = |view: &TerminalView, col: f32, row: f32| {
                view.link_at_with(point(px(9.0 * col + 1.0), px(18.0 * row + 1.0)), |path| Some(links::resolve(path, view.cwd.as_deref(), view.address.contains('/'))))
                    .map(|(target, _)| target)
            };
            assert!(hit(view, 6.0, 0.0).is_none());

            let rules: Vec<links::Rule> = serde_json::from_value(json!([{"kind":"file","pattern":"."}])).unwrap();
            view.link_handlers.borrow_mut().push(("viewer".into(), rules.into()));
            let pos = point(px(9.0 * 6.0 + 1.0), px(1.0));
            let (pending, query) = view.link_query(pos);
            assert!(pending.is_none(), "unverified candidates are not yet actionable");
            let resolved = query.resolve(|| true);
            let Some((LinkTarget::External(missing), _)) = view.link_at_with(pos, |path| resolved.get(path).cloned()) else {
                panic!("missing link handler after resolution");
            };
            assert_eq!(missing.handlers[0].1, json!({"kind":"file", "raw":"./gone.png", "path":null}));
            assert!(missing.native.is_none());

            mods::publish_terminals(json!([{"address":"peer.test/t7"}]));
            assert!(matches!(hit(view, 7.0, 1.0), Some(LinkTarget::Terminal(address)) if address == "peer.test/t7"));
            mods::publish_terminals(json!([]));

            let Some(LinkTarget::External(file)) = hit(view, 5.0, 3.0) else { panic!("missing joined link") };
            assert_eq!(file.handlers[0].1["raw"], "./abc/defg/x.png");
            assert_eq!(file.native, Some(links::Target::File(joined)));
        });
        std::fs::remove_dir_all(cwd).unwrap();
    }

    #[gpui::test]
    fn attach_errors_do_not_announce_a_terminal_exit(cx: &mut gpui::TestAppContext) {
        use gpui::*;
        let view = cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "remote/t1".into(), (40, 5), cx));
        let ends = cx.new(|cx| {
            cx.subscribe(&view, |count: &mut usize, _, event: &super::TerminalEvent, _| {
                if matches!(event, super::TerminalEvent::Ended) {
                    *count += 1;
                }
            }).detach();
            0usize
        });
        cx.run_until_parked();
        for kind in ["not_found", "unavailable", "permission_denied"] {
            view.update(cx, |view, cx| {
                let error = crate::hc::RpcError(json!({ "message": "attach failed", "data": { "kind": kind } }));
                view.attached(Err(error.into()), (40, 5), cx);
            });
            cx.run_until_parked();
            assert_eq!(ends.read_with(cx, |count, _| *count), 0, "{kind}");
        }
        view.update(cx, |view, cx| {
            let error = crate::hc::RpcError(json!({ "message": "program finished", "data": { "kind": "finished" } }));
            view.attached(Err(error.into()), (40, 5), cx);
        });
        cx.run_until_parked();
        assert_eq!(ends.read_with(cx, |count, _| *count), 1);
    }

    #[gpui::test]
    fn terminal_attaches_only_after_its_first_fit(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        let terminal = cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (120, 40), cx));
        cx.run_until_parked();
        terminal.read_with(cx, |terminal, _| assert!(!terminal.lost, "must not contact the core before layout"));
        terminal.update(cx, |terminal, _| terminal.fit(114, 30, size(px(8.), px(18.)), 1.));
        cx.run_until_parked();
        terminal.read_with(cx, |terminal, _| {
            assert!(terminal.lost, "the fitted pane must attempt to attach");
            assert_eq!(terminal.dimensions(), (114, 30));
        });
    }

    #[gpui::test]
    fn an_unpainted_terminal_attaches_at_its_creation_deadline(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        let terminal = cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (120, 40), cx));
        cx.run_until_parked();
        cx.executor().advance_clock(std::time::Duration::from_millis(99));
        cx.run_until_parked();
        terminal.read_with(cx, |terminal, _| assert!(!terminal.lost));
        cx.executor().advance_clock(std::time::Duration::from_millis(1));
        cx.run_until_parked();
        terminal.read_with(cx, |terminal, _| {
            assert!(terminal.lost, "an unpainted view must not wait forever");
            assert_eq!(terminal.dimensions(), (120, 40));
        });
    }

    #[gpui::test]
    fn fit_and_claim_keep_the_stream_grid_until_the_core_confirms(cx: &mut gpui::TestAppContext) {
        use gpui::*;
        use super::TerminalView;

        let terminal = cx.new(|cx| TerminalView::attach(crate::hc::offline(), "t1".into(), (120, 40), cx));
        let (_tx, stream) = async_channel::unbounded();
        terminal.update(cx, |terminal, cx| {
            terminal.fit(114, 30, size(px(8.), px(18.)), 1.);
            let attached = crate::hc::Attached { channel: 7, stream, terminal: Value::Null, size_control: true };
            assert!(terminal.attached(Ok(attached), (120, 40), cx).is_some());

            terminal.ingest([super::Stream::SizeControl { cols: 88, rows: 24, leads: false }], cx);
            assert!(terminal.grid.borrow().show_fit());
            terminal.fit(110, 30, size(px(8.), px(18.)), 1.5);
            terminal.grid.borrow().request_fit();
            assert_eq!(terminal.dimensions(), (88, 24));
            assert_eq!(terminal.grid.borrow().vt_cell, (12, 27));
            assert!(terminal.grid.borrow().show_fit());

            terminal.ingest([super::Stream::SizeControl { cols: 88, rows: 24, leads: true }], cx);
            assert_eq!(terminal.dimensions(), (88, 24));
            assert!(!terminal.grid.borrow().show_fit());
            terminal.ingest([super::Stream::SizeControl { cols: 110, rows: 30, leads: true }], cx);
            assert_eq!(terminal.dimensions(), (110, 30));
        });
    }

    #[gpui::test]
    fn terminal_discards_replay_for_an_outdated_pane_size(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        let terminal = cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (120, 40), cx));
        let (tx, rx) = async_channel::unbounded();
        terminal.update(cx, |terminal, cx| {
            terminal.fit(114, 30, size(px(8.), px(18.)), 1.);
            let attached = crate::hc::Attached { channel: 7, stream: rx, terminal: json!({"title": "outdated replay"}), size_control: false };
            assert!(terminal.attached(Ok(attached), (120, 40), cx).is_none());
            assert!(terminal.grid.borrow().channel.is_none());
            assert_ne!(terminal.title, "outdated replay");
            assert!(tx.is_closed(), "the wrong-sized replay must not be consumed");
        });
    }

    #[gpui::test]
    fn terminal_release_ends_window_text_selection(cx: &mut gpui::TestAppContext) {
        use gpui::*;
        use gpui_base::{TextSelectionLayer, TextView, TextViewState};

        struct Root {
            terminal: Entity<super::TerminalView>,
            text: Entity<TextViewState>,
        }
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().flex().flex_col().w(px(400.)).child(TextSelectionLayer)
                    .child(div().w_full().h(px(100.)).child(self.terminal.clone()))
                    // Separate mod roots install layers on both sides of the terminal.
                    .child(TextSelectionLayer)
                    .child(TextView::new(&self.text).scrollable(false).selectable(true))
                    .child(TextSelectionLayer)
            }
        }
        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| Root {
            terminal: cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 5), cx)),
            text: cx.new(|cx| TextViewState::markdown("Move the pointer over this selectable text.", cx)),
        });
        cx.run_until_parked();
        let terminal = point(px(50.), px(50.));
        let (start, end) = root.read_with(cx, |root, cx| {
            let bounds = root.text.read(cx).bounds();
            assert!(bounds.size.height > px(0.));
            (point(bounds.left() + px(2.), bounds.top() + px(10.)),
             point(bounds.left() + px(150.), bounds.top() + px(10.)))
        });
        for _ in 0..2 {
            cx.simulate_mouse_down(terminal, MouseButton::Left, Modifiers::default());
            cx.simulate_mouse_up(terminal, MouseButton::Left, Modifiers::default());
            cx.simulate_mouse_move(start, None, Modifiers::default());
            cx.simulate_mouse_move(end, None, Modifiers::default());
            assert!(root.read_with(cx, |root, cx| root.text.read(cx).selected_text()).is_empty());

            cx.simulate_mouse_down(start, MouseButton::Left, Modifiers::default());
            cx.simulate_mouse_move(end, Some(MouseButton::Left), Modifiers::default());
            cx.simulate_mouse_up(end, MouseButton::Left, Modifiers::default());
            assert!(!root.read_with(cx, |root, cx| root.text.read(cx).selected_text()).is_empty());
        }
    }

    #[gpui::test]
    fn shift_click_extends_a_mouse_selection(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().size_full().child(self.0.clone())
            }
        }
        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| Root(cx.new(|cx| {
            let terminal = super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 5), cx);
            terminal.grid.borrow_mut().vt.write(b"alpha beta gamma\r\nsecond row here\r\nthird row");
            terminal
        })));
        cx.run_until_parked();
        let at = |cx: &mut gpui::VisualTestContext, col: f32, row: f32| root.read_with(cx, |root, cx| {
            let g = root.0.read(cx).grid.borrow();
            point(g.origin.x + g.cell.width * (col + 0.25), g.origin.y + g.cell.height * (row + 0.5))
        });
        let selected = |cx: &mut gpui::VisualTestContext| root.read_with(cx, |root, cx| {
            root.0.read(cx).grid.borrow().vt.selection_text()
        });
        let shift = Modifiers { shift: true, ..Default::default() };

        // A drag takes a cell once the pointer passes its middle.
        let (from, to) = (at(cx, 6., 0.), at(cx, 9.5, 0.));
        cx.simulate_mouse_down(from, MouseButton::Left, Modifiers::default());
        cx.simulate_mouse_move(to, Some(MouseButton::Left), Modifiers::default());
        cx.simulate_mouse_up(to, MouseButton::Left, Modifiers::default());
        assert_eq!(selected(cx).as_deref(), Some("beta"));

        let far = at(cx, 5., 1.);
        cx.simulate_mouse_down(far, MouseButton::Left, shift);
        cx.simulate_mouse_up(far, MouseButton::Left, shift);
        assert_eq!(selected(cx).as_deref(), Some("beta gamma\nsecond"), "Shift+click keeps the start and moves the end");

        // In a program that tracks the mouse, Shift keeps the click Herdr's and still extends.
        root.update(cx, |root, cx| root.0.update(cx, |t, _| t.grid.borrow_mut().vt.write(b"\x1b[?1000h\x1b[?1006h")));
        let back = at(cx, 0., 0.);
        cx.simulate_mouse_down(back, MouseButton::Left, shift);
        cx.simulate_mouse_up(back, MouseButton::Left, shift);
        assert_eq!(selected(cx).as_deref(), Some("alpha b"), "clicking before the start reverses it");

        // A plain click still starts over.
        root.update(cx, |root, cx| root.0.update(cx, |t, _| t.grid.borrow_mut().vt.write(b"\x1b[?1000l\x1b[?1006l")));
        cx.simulate_mouse_down(far, MouseButton::Left, Modifiers::default());
        cx.simulate_mouse_up(far, MouseButton::Left, Modifiers::default());
        assert_eq!(selected(cx), None);

        let click = |cx: &mut gpui::VisualTestContext, pos, modifiers| {
            cx.simulate_mouse_down(pos, MouseButton::Left, modifiers);
            cx.simulate_mouse_up(pos, MouseButton::Left, modifiers);
        };
        click(cx, from, Modifiers::default());
        click(cx, from, Modifiers::default());
        assert_eq!(selected(cx).as_deref(), Some("beta"));
        click(cx, far, shift);
        assert_eq!(selected(cx).as_deref(), Some("beta gamma\nsecond"));
        click(cx, from, Modifiers::default());
        assert_eq!(selected(cx), None, "the Shift+click ended the earlier click sequence");

        root.update(cx, |root, cx| root.0.update(cx, |t, _| t.grid.borrow_mut().vt.write(b"\x1b[?1000h\x1b[?1006h")));
        for (click_count, expected) in [(1, None), (2, Some("gamma")), (3, Some("alpha beta gamma"))] {
            let position = at(cx, 13., 0.);
            cx.simulate_event(MouseDownEvent { button: MouseButton::Left, position, modifiers: shift, click_count, first_mouse: false });
            cx.simulate_event(MouseUpEvent { button: MouseButton::Left, position, modifiers: shift, click_count });
            assert_eq!(selected(cx).as_deref(), expected, "Shift+click count {click_count} with mouse tracking");
        }
    }

    #[gpui::test]
    fn each_terminal_keeps_its_find_bar_inside_its_own_pane(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root {
            first: Entity<super::TerminalView>,
            second: Entity<super::TerminalView>,
        }
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().flex().size_full()
                    .child(div().w(px(320.0)).h(px(150.0)).child(self.first.clone()))
                    .child(div().w(px(320.0)).h(px(150.0)).child(self.second.clone()))
            }
        }

        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| Root {
            first: cx.new(|cx| {
                let terminal = super::TerminalView::attach(crate::hc::offline(), "t1".into(), (32, 6), cx);
                terminal.grid.borrow_mut().vt.write(b"alpha result");
                terminal
            }),
            second: cx.new(|cx| {
                let terminal = super::TerminalView::attach(crate::hc::offline(), "t2".into(), (32, 6), cx);
                terminal.grid.borrow_mut().vt.write(b"beta result");
                terminal
            }),
        });
        cx.run_until_parked();

        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.first.update(app, |terminal, cx| terminal.open_search(window, cx));
            });
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("a l p h a");
        cx.run_until_parked();
        assert!(cx.debug_bounds("find-bar").is_some());
        root.read_with(cx, |root, cx| {
            assert!(root.first.read(cx).search_open);
            assert!(!root.second.read(cx).search_open);
            assert_eq!(root.first.read(cx).search_query, "alpha");
        });

        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.second.update(app, |terminal, cx| terminal.open_search(window, cx));
            });
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("b e t a");
        cx.run_until_parked();
        assert!(cx.debug_bounds("find-bar").is_some());
        root.read_with(cx, |root, cx| {
            assert!(root.first.read(cx).search_open);
            assert!(root.second.read(cx).search_open);
            assert_eq!(root.first.read(cx).search_query, "alpha");
            assert_eq!(root.second.read(cx).search_query, "beta");
        });
    }

    #[gpui::test]
    fn find_input_does_not_type_into_terminal_and_escape_closes_it(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().size_full().child(self.0.clone())
            }
        }

        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| Root(cx.new(|cx| {
            let terminal = super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 6), cx);
            terminal.grid.borrow_mut().vt.write(b"needle appears here");
            terminal
        })));
        cx.run_until_parked();

        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| terminal.open_search(window, cx));
            });
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("n e e d l e enter");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| {
            let terminal = root.0.read(cx);
            assert_eq!(terminal.search_query, "needle");
            let frame = terminal.grid.borrow_mut().vt.frame();
            let text: String = frame.rows[0].iter().map(|cell| cell.text.as_str()).collect();
            assert!(text.starts_with("needle appears here"), "search input leaked into the shell: {text:?}");
        });

        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| assert!(!root.0.read(cx).search_open));
    }

    #[gpui::test]
    fn reconnect_keeps_find_searching_the_new_terminal(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        cx.update(gpui_base::init);
        let terminal = cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 6), cx));
        let (_, cx) = cx.add_window_view(|_, _| gpui::Empty);
        cx.update(|window, app| terminal.update(app, |terminal, cx| {
            terminal.open_search(window, cx);
            terminal.search_query = "needle".into();
            terminal.reattach(crate::hc::offline(), cx);
            let mut grid = terminal.grid.borrow_mut();
            grid.vt.write(b"replayed needle\r\n");
            for _ in 0..1000 {
                grid.vt.progress_search();
                if grid.vt.search_progress().complete { break; }
            }
            assert!(grid.vt.search_progress().complete);
            assert_eq!(grid.vt.search_progress().total, 1);
            assert_eq!(grid.vt.frame().search_spans.len(), 1);
            grid.vt.set_search_needle("replayed");
            for _ in 0..1000 {
                grid.vt.progress_search();
                if grid.vt.search_progress().complete { break; }
            }
            assert_eq!(grid.vt.search_progress().total, 1, "query edits must keep working after reconnect");
        }));
    }

    #[gpui::test]
    fn keyboard_selection_copies_through_the_existing_clipboard(cx: &mut gpui::TestAppContext) {
        use gpui::*;
        let terminal = cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (20, 3), cx));
        terminal.update(cx, |terminal, cx| {
            terminal.grid.borrow_mut().vt.write(b"hello world\r\nsecond line");
            cx.write_to_clipboard(ClipboardItem::new_string("untouched".into()));
            terminal.selection_command("terminal.select", &serde_json::json!({"at": {"row": 0, "col": 1}, "mode": "line"}), cx).unwrap();
            assert_eq!(cx.read_from_clipboard().unwrap().text().as_deref(), Some("untouched"));
            #[cfg(target_os = "linux")]
            assert_eq!(cx.read_from_primary().unwrap().text().as_deref(), Some("hello world"));
            assert!(terminal.copy(cx));
            assert_eq!(cx.read_from_clipboard().unwrap().text().as_deref(), Some("hello world"));
            terminal.selection_command("terminal.clear_selection", &serde_json::json!({}), cx).unwrap();
            assert!(!terminal.copy(cx));
            assert!(terminal.selection_command("terminal.adjust_selection", &serde_json::json!({"direction": "left"}), cx).is_err());
            for at in [serde_json::json!({"row": -1, "col": 0}), serde_json::json!({"row": 0.5, "col": 0}), serde_json::json!("viewport")] {
                assert!(terminal.selection_command("terminal.select", &serde_json::json!({"at": at}), cx).is_err());
            }
            terminal.selection_command("terminal.select", &serde_json::json!({"at": "cursor"}), cx).unwrap();
            let selection = terminal.selection().unwrap();
            assert_eq!(selection.start, crate::vt::CellPosition { row: 1, col: 11 });
            assert_eq!(selection.end, selection.start);

            let at = serde_json::json!({"row": 0, "col": 6});
            let to = serde_json::json!({"row": 1, "col": 5});
            terminal.selection_command("terminal.select", &serde_json::json!({"at": at, "to": to}), cx).unwrap();
            let expected = crate::vt::SelectionPositions {
                start: crate::vt::CellPosition { row: 0, col: 6 },
                end: crate::vt::CellPosition { row: 1, col: 5 },
            };
            assert_eq!(terminal.selection(), Some(expected));
            for to in [serde_json::json!({"row": -1, "col": 0}), serde_json::json!({"row": 0.5, "col": 0}), serde_json::json!("cursor")] {
                assert!(terminal.selection_command("terminal.select", &serde_json::json!({"to": to}), cx).is_err());
                assert_eq!(terminal.selection(), Some(expected));
            }
            assert!(terminal.copy(cx));
            assert_eq!(cx.read_from_clipboard().unwrap().text().as_deref(), Some("world\nsecond"));
        });
    }

    #[gpui::test]
    fn select_all_waits_for_copy_and_typing_clears_it(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        let terminal = cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (20, 3), cx));
        let (_, cx) = cx.add_window_view(|_, _| gpui::Empty);
        cx.update(|window, app| {
            app.write_to_clipboard(ClipboardItem::new_string("untouched".into()));
            terminal.update(app, |terminal, cx| {
                terminal.grid.borrow_mut().vt.write(b"history\r\nscreen");
                terminal.select_all(cx);
                assert_eq!(cx.read_from_clipboard().unwrap().text().as_deref(), Some("untouched"));
                assert!(terminal.copy(cx));
                assert_eq!(cx.read_from_clipboard().unwrap().text().as_deref(), Some("history\nscreen"));
                terminal.clear_selection(cx);
                assert!(!terminal.copy(cx));
                terminal.select_all(cx);
                terminal.key_down(&KeyDownEvent {
                    keystroke: Keystroke::parse("x").unwrap(),
                    is_held: false,
                    prefer_character_input: false,
                }, window, cx);
                assert_eq!(terminal.grid.borrow().vt.selection_text(), None);
            });
        });
    }

    #[gpui::test]
    fn macos_edit_menu_follows_keyboard_focus(cx: &mut gpui::TestAppContext) {
        use gpui::*;
        use gpui_base::input::{Input, InputState};
        use nerdlab_shell::action::ShellAction;

        struct Root {
            terminal: Entity<super::TerminalView>,
            input: Entity<InputState>,
            plain: FocusHandle,
        }
        impl Render for Root {
            fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                div().size_full()
                    .on_action(cx.listener(|this, action: &ShellAction, window, cx| {
                        if crate::macos::dispatch_edit(action, this.terminal.read(cx).owns_keyboard_focus(window, cx), window, cx) {
                            return;
                        }
                        this.terminal.update(cx, |terminal, cx| match action.id() {
                            "terminal.copy" => { terminal.copy(cx); }
                            "terminal.paste" => terminal.paste(cx),
                            _ => cx.propagate(),
                        });
                    }))
                    .child(Input::new(&self.input))
                    .child(div().track_focus(&self.plain).h(px(30.)).child("sidebar"))
                    .child(div().h(px(150.)).child(self.terminal.clone()))
            }
        }

        let menu_action = |title: &str| {
            crate::macos::menus(&[], None).into_iter()
                .find(|menu| menu.name == "Edit").unwrap().items.into_iter()
                .find_map(|item| match item {
                    MenuItem::Action { name, action, .. } if name == title => Some(action.as_any().downcast_ref::<ShellAction>().unwrap().clone()),
                    _ => None,
                }).unwrap()
        };
        cx.update(gpui_base::init);
        cx.update(|app| app.bind_keys([
            KeyBinding::new("cmd-v", ShellAction::new("terminal.paste"), None),
            KeyBinding::new("cmd-c", ShellAction::new("terminal.copy"), None),
        ]));
        let (root, cx) = cx.add_window_view(|window, cx| Root {
            terminal: cx.new(|cx| {
                let terminal = super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 6), cx);
                terminal.grid.borrow_mut().vt.write(b"terminal selection");
                terminal
            }),
            input: cx.new(|cx| InputState::new(window, cx).default_value("field selection")),
            plain: cx.focus_handle(),
        });
        cx.run_until_parked();
        cx.update(|window, app| root.update(app, |root, app| {
            root.terminal.update(app, |terminal, cx| {
                terminal.selection_command("terminal.select", &serde_json::json!({"at": {"row": 0, "col": 0}, "mode": "line"}), cx).unwrap();
            });
            root.input.update(app, |input, cx| {
                input.focus(window, cx);
                input.select_all(window, cx);
            });
        }));
        cx.run_until_parked();

        cx.dispatch_action(menu_action("Copy"));
        cx.run_until_parked();
        cx.update(|_, app| assert_eq!(app.read_from_clipboard().unwrap().text().as_deref(), Some("field selection")));
        cx.update(|_, app| app.write_to_clipboard(ClipboardItem::new_string("pasted\ntext".into())));
        cx.dispatch_action(menu_action("Paste"));
        cx.run_until_parked();
        root.read_with(cx, |root, app| {
            assert_eq!(root.input.read(app).value().as_str(), "pastedtext");
            assert!(root.terminal.read(app).typed_at.get().is_none(), "paste reached the terminal behind the field");
        });

        for from_menu in [true, false] {
            cx.update(|window, app| root.update(app, |root, app| {
                root.plain.focus(window, app);
                root.terminal.update(app, |terminal, _| terminal.typed_at.set(None));
                app.write_to_clipboard(ClipboardItem::new_string("plain focus paste".into()));
            }));
            cx.run_until_parked();
            if from_menu {
                cx.dispatch_action(menu_action("Paste"));
            } else {
                cx.simulate_keystrokes("cmd-v");
            }
            cx.run_until_parked();
            root.read_with(cx, |root, app| {
                assert!(root.terminal.read(app).typed_at.get().is_some(), "plain focus swallowed paste (menu={from_menu})");
                assert_eq!(root.input.read(app).value().as_str(), "pastedtext");
            });
            if from_menu {
                cx.dispatch_action(menu_action("Copy"));
            } else {
                cx.simulate_keystrokes("cmd-c");
            }
            cx.run_until_parked();
            cx.update(|_, app| assert_eq!(app.read_from_clipboard().unwrap().text().as_deref(), Some("terminal selection")));
        }

        cx.update(|window, app| root.read_with(app, |root, _| root.terminal.clone()).update(app, |terminal, cx| {
            terminal.focus_handle().focus(window, cx);
        }));
        cx.run_until_parked();
        cx.dispatch_action(menu_action("Copy"));
        cx.run_until_parked();
        cx.update(|_, app| assert_eq!(app.read_from_clipboard().unwrap().text().as_deref(), Some("terminal selection")));
        cx.dispatch_action(menu_action("Paste"));
        cx.run_until_parked();
        root.read_with(cx, |root, app| {
            assert!(root.terminal.read(app).typed_at.get().is_some(), "focused terminal did not receive paste");
            assert_eq!(root.input.read(app).value().as_str(), "pastedtext");
        });

        cx.update(|window, app| root.read_with(app, |root, _| root.terminal.clone()).update(app, |terminal, cx| {
            terminal.typed_at.set(None);
            terminal.open_search(window, cx);
        }));
        cx.run_until_parked();
        cx.update(|_, app| app.write_to_clipboard(ClipboardItem::new_string("find needle".into())));
        cx.dispatch_action(menu_action("Paste"));
        cx.run_until_parked();
        root.read_with(cx, |root, app| {
            let terminal = root.terminal.read(app);
            assert_eq!(terminal.search_query, "find needle");
            assert!(terminal.typed_at.get().is_none(), "Find paste reached the terminal");
        });
        cx.update(|window, app| root.read_with(app, |root, _| root.terminal.clone()).update(app, |terminal, cx| {
            terminal.search_input.as_ref().unwrap().update(cx, |input, cx| input.select_all(window, cx));
        }));
        cx.dispatch_action(menu_action("Copy"));
        cx.run_until_parked();
        cx.update(|_, app| assert_eq!(app.read_from_clipboard().unwrap().text().as_deref(), Some("find needle")));
    }

    #[gpui::test]
    fn shipped_clipboard_aliases_edit_find_without_terminal_input(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                div().key_context("Herdr").size_full()
                    .on_action(cx.listener(|this, action: &nerdlab_shell::action::ShellAction, _, cx| {
                        match action.id() {
                            "terminal.paste" => this.0.update(cx, |terminal, cx| terminal.paste(cx)),
                            "terminal.copy" => { this.0.update(cx, |terminal, cx| terminal.copy(cx)); }
                            _ => cx.propagate(),
                        }
                    }))
                    .child(self.0.clone())
            }
        }

        cx.update(gpui_base::init);
        let bindings = cx.read(|app| crate::keys::parse(crate::keys::DEFAULTS, app)).expect("shipped keys parse");
        cx.update(|app| crate::keys::install(bindings, app));
        let (root, cx) = cx.add_window_view(|_, cx| {
            Root(cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 6), cx)))
        });
        cx.run_until_parked();
        let aliases: &[(&str, &str)] = if cfg!(target_os = "macos") {
            &[("cmd-v", "cmd-c")]
        } else {
            &[("ctrl-shift-v", "ctrl-shift-c"), ("shift-insert", "ctrl-insert")]
        };
        for &(paste, copy) in aliases {
            cx.update(|window, app| {
                root.update(app, |root, app| {
                    root.0.update(app, |terminal, cx| terminal.open_search(window, cx));
                });
                app.write_to_clipboard(ClipboardItem::new_string("needle".into()));
            });
            cx.run_until_parked();
            cx.simulate_keystrokes(paste);
            cx.run_until_parked();
            root.read_with(cx, |root, cx| {
                let terminal = root.0.read(cx);
                assert_eq!(terminal.search_query, "needle", "{paste}");
                assert!(terminal.typed_at.get().is_none(), "{paste} sent terminal input");
            });
            cx.simulate_keystrokes(if cfg!(target_os = "macos") { "cmd-a" } else { "ctrl-a" });
            cx.update(|_, app| app.write_to_clipboard(ClipboardItem::new_string("unchanged".into())));
            cx.simulate_keystrokes(copy);
            cx.run_until_parked();
            cx.update(|_, app| assert_eq!(app.read_from_clipboard().unwrap().text().as_deref(), Some("needle"), "{copy}"));
            root.read_with(cx, |root, cx| assert!(root.0.read(cx).typed_at.get().is_none(), "{copy} sent terminal input"));
        }
    }

    #[gpui::test]
    fn reopening_the_find_bar_selects_the_kept_query(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().size_full().child(self.0.clone())
            }
        }

        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| Root(cx.new(|cx| {
            let terminal = super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 6), cx);
            terminal.grid.borrow_mut().vt.write(b"needle appears here");
            terminal
        })));
        cx.run_until_parked();

        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| terminal.open_search(window, cx));
            });
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("n e e d l e");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| assert_eq!(root.0.read(cx).search_query, "needle"));

        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| assert!(!root.0.read(cx).search_open));

        // The kept query comes back selected, so typing replaces it instead
        // of appending to the stale needle.
        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| terminal.open_search(window, cx));
            });
        });
        cx.run_until_parked();
        root.read_with(cx, |root, cx| {
            let terminal = root.0.read(cx);
            assert!(terminal.search_open);
            assert_eq!(terminal.search_query, "needle");
            let input = terminal.search_input.as_ref().unwrap().read(cx);
            assert_eq!(input.selected_range(), 0.."needle".len());
        });
        cx.simulate_keystrokes("x y z");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| assert_eq!(root.0.read(cx).search_query, "xyz"));
    }

    #[gpui::test]
    fn find_bar_chevrons_step_older_up_and_newer_down(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().size_full().child(self.0.clone())
            }
        }

        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| Root(cx.new(|cx| {
            let terminal = super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 5), cx);
            terminal.grid.borrow_mut().vt.write(b"old alpha\r\nbetween\r\nnew alpha");
            terminal
        })));
        cx.run_until_parked();

        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| terminal.open_search(window, cx));
            });
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("a l p h a");
        cx.run_until_parked();

        let click = |cx: &mut gpui::VisualTestContext, selector: &'static str| {
            let at = cx.debug_bounds(selector).unwrap_or_else(|| panic!("{selector} is laid out")).center();
            cx.simulate_mouse_move(at, None, Modifiers::default());
            cx.simulate_mouse_down(at, MouseButton::Left, Modifiers::default());
            cx.simulate_mouse_up(at, MouseButton::Left, Modifiers::default());
            cx.run_until_parked();
        };
        let selected_row = |cx: &mut gpui::VisualTestContext| {
            root.read_with(cx, |root, cx| {
                root.0.read(cx).grid.borrow_mut().vt.frame()
                    .search_spans.iter()
                    .filter(|span| span.selected)
                    .map(|span| span.row)
                    .collect::<Vec<_>>()
            })
        };

        click(cx, "find-up");
        assert_eq!(selected_row(cx), vec![2], "the newest match, at the bottom, is selected first");
        click(cx, "find-up");
        assert_eq!(selected_row(cx), vec![0], "the second press up is the older match");
        click(cx, "find-down");
        assert_eq!(selected_row(cx), vec![2]);
    }

    #[gpui::test]
    fn input_methods_follow_keyboard_focus_while_the_find_bar_is_open(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().size_full().child(self.0.clone())
            }
        }

        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| Root(cx.new(|cx| {
            super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 6), cx)
        })));
        cx.run_until_parked();

        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| {
                    terminal.open_search(window, cx);
                    gpui::EntityInputHandler::replace_text_in_range(terminal, None, "leak", window, cx);
                    gpui::EntityInputHandler::replace_and_mark_text_in_range(terminal, None, "leak", None, window, cx);
                });
            });
        });
        root.read_with(cx, |root, cx| {
            let terminal = root.0.read(cx);
            assert!(terminal.typed_at.get().is_none(), "text reached the program while the find field held the keys");
            assert!(terminal.grid.borrow().marked.is_none(), "composition previewed while the find field held the keys");
        });

        // The terminal canvas was clicked: the terminal root (not the find
        // field) owns keyboard focus, so text input methods reach the program
        // while the bar stays open.
        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| {
                    terminal.focus.focus(window, cx);
                    gpui::EntityInputHandler::replace_text_in_range(terminal, None, "typed", window, cx);
                });
            });
        });
        root.read_with(cx, |root, cx| {
            let terminal = root.0.read(cx);
            assert!(terminal.search_open);
            assert!(terminal.typed_at.get().is_some(), "text did not reach the program once the terminal held the keys");
        });
    }

    #[gpui::test]
    fn typing_reaches_the_program_while_the_find_bar_is_open(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().size_full().child(self.0.clone())
            }
        }

        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| Root(cx.new(|cx| {
            super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 6), cx)
        })));
        cx.run_until_parked();

        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| terminal.open_search(window, cx));
            });
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("l s");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| {
            let terminal = root.0.read(cx);
            assert_eq!(terminal.search_query, "ls");
            assert!(terminal.typed_at.get().is_none(), "keystrokes reached the program while the find field held the keys");
        });

        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| terminal.focus.focus(window, cx));
            });
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("l s");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| {
            let terminal = root.0.read(cx);
            assert!(terminal.search_open);
            assert!(terminal.typed_at.get().is_some(), "keystrokes did not reach the program once the terminal held the keys");
        });

        cx.update(|_, app| root.update(app, |root, app| {
            root.0.update(app, |terminal, _| terminal.typed_at.set(None));
        }));
        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| {
            let terminal = root.0.read(cx);
            assert!(terminal.search_open, "terminal Escape must not close Find");
            assert!(terminal.typed_at.get().is_some(), "Escape must reach the program");
        });
    }

    #[gpui::test]
    fn shipped_find_binding_opens_search_but_ctrl_f_reaches_the_program(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                div()
                    .key_context("Herdr")
                    .size_full()
                    .on_action(cx.listener(|this, action: &nerdlab_shell::action::ShellAction, window, cx| {
                        if action.id() == "terminal.search" {
                            this.0.update(cx, |terminal, cx| terminal.open_search(window, cx));
                        } else {
                            cx.propagate();
                        }
                    }))
                    .child(self.0.clone())
            }
        }

        cx.update(gpui_base::init);
        let bindings = cx.read(|app| crate::keys::parse(crate::keys::DEFAULTS, app)).expect("shipped keys parse");
        cx.update(|app| crate::keys::install(bindings, app));
        let (root, cx) = cx.add_window_view(|_, cx| {
            Root(cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 6), cx)))
        });
        cx.run_until_parked();
        cx.update(|window, app| {
            root.update(app, |root, app| {
                root.0.update(app, |terminal, cx| terminal.focus.focus(window, cx));
            });
        });

        cx.simulate_keystrokes("ctrl-f");
        cx.run_until_parked();
        root.read_with(cx, |root, cx| {
            let terminal = root.0.read(cx);
            assert!(!terminal.search_open);
            assert!(terminal.typed_at.get().is_some(), "Ctrl+F must reach the program");
        });
        cx.simulate_keystrokes(if cfg!(target_os = "macos") { "cmd-f" } else { "ctrl-shift-f" });
        cx.run_until_parked();
        root.read_with(cx, |root, cx| assert!(root.0.read(cx).search_open));
        assert!(cx.debug_bounds("find-bar").is_some());
    }

    #[test]
    fn link_cache_never_applies_another_hover_or_folder_result() {
        use super::*;
        let first = LinkQuery { cwd: Some("/first".into()), paths: vec!["src/main.rs".into()] };
        let second = LinkQuery { cwd: Some("/second".into()), paths: first.paths.clone() };
        let mut cache = LinkCache::default();
        assert!(first.resolve(|| false).is_empty(), "a stale hover must not start filesystem checks");
        assert!(cache.request(Some(first.clone())));
        assert!(cache.resolved.is_none());
        assert!(cache.request(Some(second.clone())));
        assert!(!cache.complete(&first, HashMap::new()));
        assert!(cache.resolved.is_none());
        assert!(cache.complete(&second, HashMap::new()));
        assert!(!cache.request(Some(second)));
        assert!(cache.request(None));
        assert!(cache.resolved.is_none());
    }

    #[gpui::test]
    fn terminal_pointer_input_prioritizes_wheel_and_button_responses(cx: &mut gpui::TestAppContext) {
        use super::*;

        cx.update(gpui_base::init);
        let (terminal, cx) = cx.add_window_view(|_, cx| TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 20), cx));
        terminal.update_in(cx, |terminal, window, cx| {
            terminal.grid.borrow_mut().channel = Some(7);
            let pos = point(px(27.), px(27.));
            let wheel = ScrollEvent {
                position: pos,
                delta: ScrollDelta::Lines(point(0., 4.)),
                ..Default::default()
            };
            terminal.scroll(&wheel, window, cx);
            assert!(terminal.typed_at.get().is_none(), "scrollback is local to the app");

            terminal.grid.borrow_mut().vt.write(b"\x1b[?1049h");
            terminal.scroll(&wheel, window, cx);
            assert!(terminal.typed_at.replace(None).is_some(), "wheel sent arrow keys to the program");

            terminal.grid.borrow_mut().vt.write(b"\x1b[?1003h\x1b[?1006h");
            terminal.scroll(&wheel, window, cx);
            assert!(terminal.typed_at.replace(None).is_some(), "wheel sent mouse input to the program");

            let mods = Modifiers::default();
            let left = Some(MouseButton::Left);
            assert!(terminal.mouse(GHOSTTY_MOUSE_ACTION_MOTION, None, pos, mods));
            assert!(terminal.typed_at.get().is_none(), "hover should keep normal output pacing");
            assert!(terminal.mouse(GHOSTTY_MOUSE_ACTION_PRESS, left, pos, mods));
            assert!(terminal.typed_at.replace(None).is_some());
            let hover = point(px(36.), px(36.));
            assert!(terminal.mouse(GHOSTTY_MOUSE_ACTION_MOTION, None, hover, mods));
            assert!(terminal.typed_at.get().is_none(), "an earlier press should not turn hover into a drag");
            let drag = point(px(45.), px(45.));
            assert!(terminal.mouse(GHOSTTY_MOUSE_ACTION_MOTION, left, drag, mods));
            assert!(terminal.typed_at.replace(None).is_some());
            assert!(terminal.mouse(GHOSTTY_MOUSE_ACTION_RELEASE, left, drag, mods));
            assert!(terminal.typed_at.replace(None).is_some());

            terminal.grid.borrow_mut().channel = None;
            terminal.scroll(&wheel, window, cx);
            assert!(terminal.typed_at.get().is_none(), "a detached pane sends nothing");
        });
    }

    #[test]
    fn mouse_buttons_only_follow_the_pane_that_took_each_press() {
        use super::*;
        let mut buttons = Vec::new();
        let left = Some(MouseButton::Left);
        let right = Some(MouseButton::Right);
        assert!(track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_MOTION, None));
        assert!(!track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_MOTION, left));
        assert!(!track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_RELEASE, left));
        assert!(track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_PRESS, left));
        assert!(track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_MOTION, left));
        assert!(!track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_RELEASE, right));
        assert_eq!(buttons, vec![MouseButton::Left]);
        assert!(track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_PRESS, right));
        assert!(track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_RELEASE, right));
        assert_eq!(buttons, vec![MouseButton::Left]);
        assert!(!track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_MOTION, right));
        assert!(track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_RELEASE, left));
        assert!(buttons.is_empty());
        assert!(!track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_MOTION, left));
        assert!(!track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_RELEASE, left));
        assert!(track_mouse_button(&mut buttons, GHOSTTY_MOUSE_ACTION_MOTION, None));
    }

    #[test]
    fn selection_autoscroll_only_runs_outside_the_grid_and_caps_speed() {
        use super::selection_scroll_lines as lines;
        assert_eq!(lines(0.0, 20.0, 40), 0);
        assert_eq!(lines(799.0, 20.0, 40), 0);
        assert_eq!(lines(-1.0, 20.0, 40), -1);
        assert_eq!(lines(800.0, 20.0, 40), 1);
        assert_eq!(lines(-41.0, 20.0, 40), -3);
        assert_eq!(lines(841.0, 20.0, 40), 3);
        assert_eq!(lines(-10_000.0, 20.0, 40), -5);
        assert_eq!(lines(10_000.0, 20.0, 40), 5);
    }

    // The native macOS text system is private to GPUI; creating MacPlatform here
    // requires the main thread. Exercise real shaping directly on Linux instead.
    #[cfg(target_os = "linux")]
    #[test]
    fn ligatures_change_glyphs_without_moving_terminal_cells() {
        use super::*;
        use std::borrow::Cow;

        let system = Arc::new(TextSystem::new(Arc::new(gpui_wgpu::CosmicTextSystem::new_without_system_fonts(crate::settings::DEFAULT_FONT))));
        system.add_fonts(vec![Cow::Borrowed(include_bytes!("../../assets/fonts/JetBrainsMono-Variable.ttf"))]).unwrap();
        let text_system = WindowTextSystem::new(system);
        let original = crate::settings::get();
        let mut settings = (*original).clone();
        settings.font_family = crate::settings::DEFAULT_FONT.into();
        for font_size in [px(10.0), px(14.0), px(24.0), px(36.0)] {
            for text in ["a=>b", "a!=b", "a===b", "a->b", "a<=b", "a>=b", "a|>b"] {
                let mut variants = Vec::new();
                for enabled in [false, true] {
                    settings.font_ligatures = enabled;
                    crate::settings::set(settings.clone());
                    let mut font = cell_font(false, false);
                    font.features = ligature_features(enabled);
                    let font_id = text_system.resolve_font(&font);
                    let width = text_system.advance(font_id, font_size, 'M').unwrap().width;
                    let run = TextRun { len: text.len(), font, ..Default::default() };
                    let line = text_system.shape_line(text.into(), font_size, std::slice::from_ref(&run), Some(width));

                    assert!(f32::from(line.width() - width * text.len() as f32).abs() < 0.1, "{text}: width drift");
                    let glyphs: Vec<_> = line.runs.iter().flat_map(|run| &run.glyphs).collect();
                    for glyph in &glyphs {
                        assert!(f32::from(glyph.position.x - width * glyph.index as f32).abs() < 0.1, "{text}: glyph drift");
                    }
                    variants.push(glyphs.iter().map(|glyph| glyph.id).collect::<Vec<_>>());
                    let cell = px(f32::from(width).round());
                    let positions: Vec<_> = (0..text.len()).map(|i| (i, cell * i as f32)).collect();
                    let aligned = text_system.shape_line(text.into(), font_size, &[run], None).with_cell_positions(&positions, cell * text.len() as f32);
                    for glyph in aligned.runs.iter().flat_map(|run| &run.glyphs) {
                        assert!((f32::from(glyph.position.x - cell * glyph.index as f32)).abs() < 0.1, "{text}: rounded grid drift");
                    }
                }
                assert_ne!(variants[0], variants[1], "{text}: ligatures must change the glyphs");
            }
        }
        crate::settings::set((*original).clone());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn ghostty_cells_and_clusters_at_fractional_scales() {
        use super::*;
        use std::borrow::Cow;
        let system = Arc::new(TextSystem::new(Arc::new(gpui_wgpu::CosmicTextSystem::new_without_system_fonts(crate::settings::DEFAULT_FONT))));
        system.add_fonts(vec![Cow::Borrowed(include_bytes!("../../assets/fonts/JetBrainsMono-Variable.ttf"))]).unwrap();
        let ts = WindowTextSystem::new(system);
        let font = font(crate::settings::DEFAULT_FONT);
        let id = ts.resolve_font(&font);
        // Ghostty's font tables at 14/16px; zoom and display scaling use physical cells.
        for (fs, scale, width, height, baseline) in [
            (14., 1., 8., 18., 14.), (16., 1., 10., 21., 16.),
            (14., 1.25, 11., 24., 19.), (14., 1.5, 13., 28., 22.),
            (14., 2., 17., 37., 29.),
            (16., 0.9, 9., 18., 14.), (16., 1.1, 11., 24., 19.),
            (13.5, 1., 8., 18., 14.),
        ] {
            let metrics = font_cell_metrics(&ts, id, fs, scale, 1.0, 1.0);
            assert_eq!(metrics.size.map(|v| v * scale), size(px(width), px(height)));
            assert_eq!(metrics.baseline * scale, px(baseline));
            for multiplier in [0.8, 1.3, 2.0] {
                let adjusted = font_cell_metrics(&ts, id, fs, scale, multiplier, 1.0);
                assert_eq!(adjusted.size.width, metrics.size.width);
                assert_eq!(adjusted.size.height * scale, px((height * multiplier).round()));
                let shift = adjusted.baseline - metrics.baseline;
                let half = (f32::from(adjusted.size.height - metrics.size.height) * scale) / 2.0;
                let physical_shift = f32::from(shift) * scale;
                assert!((physical_shift - half.floor()).abs() < 1e-4 || (physical_shift - half.ceil()).abs() < 1e-4);
                assert!((f32::from(adjusted.underline - metrics.underline - shift)).abs() < 1e-4);
                assert!((f32::from(adjusted.strike - metrics.strike - shift)).abs() < 1e-4);
                assert_eq!(adjusted.underline_thickness, metrics.underline_thickness);
            }
            for multiplier in [0.8, 0.95, 1.3, 2.0] {
                let adjusted = font_cell_metrics(&ts, id, fs, scale, 1.0, multiplier);
                assert_eq!(adjusted.size.height, metrics.size.height);
                assert_eq!(adjusted.size.width * scale, px(adjusted_cell_width(width, multiplier)));
                assert_eq!((adjusted.baseline, adjusted.underline, adjusted.strike), (metrics.baseline, metrics.underline, metrics.strike));
            }
            let text = "H".repeat(60);
            let run = TextRun { len: text.len(), font: font.clone(), ..Default::default() };
            let positions: Vec<_> = (0..60).map(|i| (i, metrics.size.width * i as f32)).collect();
            let line = ts.shape_line(text.into(), px(fs), &[run], None).with_cell_positions(&positions, metrics.size.width * 60.);
            for glyph in line.runs.iter().flat_map(|r| &r.glyphs) {
                assert_eq!(glyph.position.x, metrics.size.width * glyph.index as f32);
            }
        }
        // Two code points in one terminal cell retain their shaped relative offset.
        let text = "x\u{301}b";
        let run = TextRun { len: text.len(), font, ..Default::default() };
        let line = ts.shape_line(text.into(), px(14.), &[run], None);
        let original: Vec<_> = line.runs.iter().flat_map(|r| &r.glyphs).map(|g| (g.index, g.position.x)).collect();
        assert!(original.iter().filter(|(index, _)| *index < 3).count() >= 2, "fixture must shape a separate combining mark");
        let aligned = line.with_cell_positions(&[(0, px(0.)), (3, px(8.))], px(16.));
        let glyphs: Vec<_> = aligned.runs.iter().flat_map(|r| &r.glyphs).collect();
        for ((index, x), glyph) in original.iter().zip(&glyphs) {
            if *index < 3 { assert_eq!(glyph.position.x - glyphs[0].position.x, *x - original[0].1); }
            else { assert_eq!(glyph.position.x, px(8.)); }
        }
    }

    /// Ghostty's `renderGlyph` move, in device pixels: half the cell's difference
    /// from the face; CoreText keeps only the part under a whole pixel when the cell
    /// is narrower, FreeType moves only into a wider cell, by whole pixels.
    #[test]
    fn glyph_x_recentres_glyphs_as_ghostty() {
        // (cell, face, CoreText, FreeType), device px
        for (cell, face, core_text, free_type) in [
            (7.0, 7.2, -0.1, 0.0),   // JetBrains Mono 12 pt at 1x
            (14.0, 14.4, -0.2, 0.0), // and at 2x
            (8.0, 8.0, 0.0, 0.0),
            (7.0, 9.6, -0.3, 0.0),   // -1.3: the whole pixel is dropped
            (8.0, 7.6, 0.2, 0.0),    // a wider cell: all the way, or the nearest whole pixel
            (9.0, 7.2, 0.9, 1.0),
        ] {
            let want = if cfg!(target_os = "macos") { core_text } else { free_type };
            let got = super::glyph_x(cell, face);
            assert!((got - want).abs() < 1e-5, "cell {cell}, face {face}: {got}, want {want}");
        }
    }

    /// Text painted on a cell starts `glyph_x` across from it, every glyph of the line
    /// with it (their cell positions come from `with_cell_positions`). gpui places a
    /// glyph on the nearest quarter device pixel, ties toward zero (`Window::paint_glyph`),
    /// so JetBrains Mono 12 pt's -0.1 px CoreText move disappears at 1x and is -0.25
    /// device px at 2x, as in Ghostty.
    #[test]
    fn cell_text_paints_glyph_x_across_from_its_cell() {
        use super::*;
        let quarter = |v: f32| (v.abs() * 4.0 - 0.5).ceil().copysign(v) / 4.0;
        let line = ShapedLine::default();
        for (scale, device) in [(1.0, 0.0), (2.0, -0.25)] {
            let metrics = CellMetrics {
                size: size(px(7.0), px(17.0)),
                glyph_x: px(glyph_x(7.0 * scale, 7.2 * scale) / scale),
                baseline: px(13.0),
                underline: px(15.0),
                underline_thickness: px(1.0),
                strike: px(9.0),
                strike_thickness: px(1.0),
            };
            for column in [0.0, 1.0, 5.0] {
                let cell = point(px(7.0 * column), px(34.0));
                let at = text_origin(&line, cell, metrics);
                assert!(f32::from(at.x - cell.x - metrics.glyph_x).abs() < 1e-4, "column {column} at {scale}x: {:?}", at.x);
                if cfg!(target_os = "macos") {
                    let placed = quarter(f32::from(at.x) * scale) - quarter(f32::from(cell.x) * scale);
                    assert_eq!(placed, device, "column {column} at {scale}x");
                } else {
                    assert_eq!(at.x, cell.x, "FreeType keeps glyphs on a cell narrower than the face");
                }
            }
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn kitty_images_stack_with_cell_backgrounds_and_glyphs_by_z() {
        use super::*;
        use base64::Engine as _;

        struct KittyGrid(Rc<RefCell<Grid>>);
        impl Render for KittyGrid {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                let grid = self.0.clone();
                canvas(|_, _, _| {}, move |bounds, _, window, cx| {
                    paint_grid(bounds, &grid, false, None, window, cx);
                }).size_full()
            }
        }

        let platform = Arc::new(gpui_wgpu::CosmicTextSystem::new_without_system_fonts(crate::settings::DEFAULT_FONT));
        TextSystem::new(platform.clone()).add_fonts(vec![
            std::borrow::Cow::Borrowed(include_bytes!("../../assets/fonts/JetBrainsMono-Variable.ttf")),
        ]).unwrap();
        let mut cx = HeadlessAppContext::with_platform(platform, Arc::new(()), gpui_platform::current_headless_renderer);
        let window = cx.open_window(size(px(160.), px(100.)), |window, cx| {
            let view = cx.new(|cx| TerminalView::attach(crate::hc::offline(), "t1".into(), (6, 3), cx));
            let grid = view.read(cx).grid.clone();
            {
                let mut grid = grid.borrow_mut();
                grid.fit(6, 3, size(px(9.), px(18.)), window.scale_factor());
                let solid = |rgb: [u8; 3]| base64::engine::general_purpose::STANDARD.encode(rgb.repeat(16));
                let blue = solid([0, 0, 255]);
                let green = solid([0, 255, 0]);
                for (id, col, rows, z, payload) in [
                    (1, 1, 3, -1073741825, &blue),
                    (2, 2, 2, i32::MIN / 2, &blue),
                    (3, 3, 3, -1, &blue),
                    (4, 3, 2, -2, &green),
                    (5, 4, 2, 0, &blue),
                ] {
                    grid.vt.write(format!("\x1b[1;{col}H\x1b_Ga=T,f=24,i={id},s=4,v=4,c=1,r={rows},C=1,z={z},q=2;{payload}\x1b\\").as_bytes());
                }
                grid.vt.write("\x1b[?25l\x1b[H\x1b[48;2;255;0;0m    \x1b[2;1H\x1b[38;2;255;255;255m████\x1b[0m\x1b[3;3H\x1b[38;2;255;255;255m▀".as_bytes());
                let mut theme = vt::theme();
                theme.selection_bg = vt::Rgb(255, 255, 0);
                grid.vt.set_theme(theme);
                grid.vt.select_at(Some(vt::CellPosition { row: 2, col: 2 }), None, "cell").unwrap();
            }
            cx.new(|_| KittyGrid(grid))
        }).unwrap();
        cx.update_window(window.into(), |view, window, cx| {
            let _ = window.draw(cx);
            let image = window.render_to_image().unwrap();
            let view = view.downcast::<KittyGrid>().unwrap();
            let grid = view.read(cx).0.borrow();
            let scale = window.scale_factor();
            let pixel = |col: f32, row: f32| {
                let x = f32::from(grid.origin.x + grid.cell.width * (col + 0.5)) * scale;
                let y = f32::from(grid.origin.y + grid.cell.height * (row + 0.5)) * scale;
                image.get_pixel(x as u32, y as u32).0
            };
            let blue = [0, 0, 255, 255];
            let white = [255, 255, 255, 255];
            assert_eq!(pixel(0., 0.), [255, 0, 0, 255], "deep negative image stays below the cell background");
            assert_eq!(pixel(0., 2.), blue, "deep negative image remains visible on the default background");
            assert_eq!(pixel(2., 2.25), [255, 255, 0, 255], "selection stays visible above the image at z=-1");
            assert_eq!(pixel(2., 1.75), white, "selected glyph stays above the selection background");
            assert_eq!(pixel(1., 0.), blue, "the cutoff itself is above the cell background");
            assert_eq!(pixel(2., 0.), blue, "the higher negative z wins over the overlapping image");
            assert_eq!(pixel(1., 1.), white, "glyph stays above the image at the cutoff");
            assert_eq!(pixel(2., 1.), white, "glyph stays above the image at z=-1");
            assert_eq!(pixel(3., 0.), blue, "image at z=0 covers the cell background");
            assert_eq!(pixel(3., 1.), blue, "image at z=0 covers the glyph");
        }).unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn fallback_symbols_fit_their_terminal_cells_pixels() {
        use super::*;
        use std::borrow::Cow;

        struct Symbols;
        impl Render for Symbols {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().size_full().bg(rgb(0x000000)).child(canvas(
                    |_, _, _| {},
                    |_, _, window, cx| {
                        let cell = cell_size(window);
                        for (y, text) in ["🕹", "🖥", "🌡", "🕹\u{fe0f}", "🖥\u{fe0f}", "🌡\u{fe0f}", "M"].iter().enumerate() {
                            let wide = text.contains('\u{fe0f}');
                            let mut row = vec![vt::Cell { text: text.to_string(), wide, fg: vt::Rgb(255, 0, 0), ..Default::default() }];
                            if wide { row.push(vt::Cell::default()); }
                            row.push(vt::Cell { text: "a".into(), fg: vt::Rgb(255, 255, 255), ..Default::default() });
                            for op in row_ops(&row, cell, None, window) {
                                if let RowOp::Text { x, line } = op {
                                    line.paint(point(px(4.) + cell.width * x as f32, cell.height * y as f32), cell.height, TextAlign::Left, None, window, cx).unwrap();
                                }
                            }
                        }
                    },
                ).size_full())
            }
        }

        let platform = Arc::new(gpui_wgpu::CosmicTextSystem::new_without_system_fonts(crate::settings::DEFAULT_FONT));
        let system = TextSystem::new(platform.clone());
        system.add_fonts(vec![
            Cow::Borrowed(include_bytes!("../../assets/fonts/JetBrainsMono-Variable.ttf")),
            Cow::Borrowed(include_bytes!("../../vendor/ghostty/src/font/res/NotoEmoji-Regular.ttf")),
        ]).unwrap();
        let mut cx = HeadlessAppContext::with_platform(platform, Arc::new(()), gpui_platform::current_headless_renderer);
        let original = crate::settings::get();
        let mut settings = (*original).clone();
        settings.font_family = crate::settings::DEFAULT_FONT.into();
        settings.font_size = 24.;
        crate::settings::set(settings);
        let window = cx.open_window(size(px(120.), px(280.)), |_, cx| cx.new(|_| Symbols)).unwrap();
        cx.update_window(window.into(), |_, window, cx| {
            let _ = window.draw(cx);
            let image = window.render_to_image().unwrap();
            let row: Vec<_> = ["a", "🕹", "a", "🖥", "a", "🌡", "a"].into_iter()
                .map(|text| vt::Cell { text: text.into(), ..Default::default() }).collect();
            let ops = row_ops(&row, cell_size(window), None, window);
            let text: Vec<_> = ops.iter().filter_map(|op| match op {
                RowOp::Text { x, line } => Some((*x, line.font_size)),
                _ => None,
            }).collect();
            assert_eq!(text.len(), 7, "oversized fallback must break a same-style run");
            for (x, size) in text {
                if x % 2 == 0 { assert_eq!(size, px(24.)); }
                else { assert!(size < px(24.)); }
            }
            for text in ["🕹\u{fe0f}", "🖥\u{fe0f}", "🌡\u{fe0f}"] {
                let row = [vt::Cell { text: text.into(), wide: true, ..Default::default() }];
                for op in row_ops(&row, cell_size(window), None, window) {
                    if let RowOp::Text { line, .. } = op { assert_eq!(line.font_size, px(24.)); }
                }
            }
            if let Ok(path) = std::env::var("NERDLAB_SYMBOL_PIXELS") { image.save(path).unwrap(); }
            let scale = window.scale_factor();
            let cell = cell_size(window);
            for (y, slots) in [1, 1, 1, 2, 2, 2, 1].into_iter().enumerate() {
                let mut inside = 0;
                let mut outside = 0;
                for (x, py, pixel) in image.enumerate_pixels() {
                    let logical_y = py as f32 / scale;
                    if logical_y < f32::from(cell.height) * y as f32 || logical_y >= f32::from(cell.height) * (y + 1) as f32 { continue; }
                    if pixel[0] > 80 && pixel[1] < 20 && pixel[2] < 20 {
                        if x as f32 / scale < 4. + f32::from(cell.width) * slots as f32 { inside += 1; } else { outside += 1; }
                    }
                }
                println!("symbol row {y}: inside={inside}, overflow={outside}");
                assert!(inside > 10, "fixture must draw row {y}");
                assert_eq!(outside, 0, "row {y} glyph must fit its {slots} cell(s)");
            }
        }).unwrap();
        crate::settings::set((*original).clone());
    }

    #[test]
    fn ordinary_output_does_not_enable_ligature_shaping() {
        use super::*;
        let font = font(crate::settings::DEFAULT_FONT);
        assert!(!needs_ligatures("hello world 123 www", &font));
        assert!(!needs_ligatures("a=b - c", &font));
        assert!(needs_ligatures("a=>b -> c", &font));
        assert!(needs_ligatures("界=>", &font));
        assert!(needs_ligatures("fi ->", &gpui::font("Fira Code")));
        assert!(needs_ligatures("fi", &gpui::font("Fira Code")));
    }

    #[gpui::test]
    fn unicode_spaces_are_shaped_but_blank_cells_are_skipped(cx: &mut gpui::TestAppContext) {
        use super::*;
        let window = cx.add_window(|_, _| Empty);
        window.update(cx, |_, window, _| {
            for (text, wide) in [("\u{3000}", true), ("\u{a0}", false), ("\u{2003}", false)] {
                let row = [vt::Cell { text: text.into(), wide, ..Default::default() }, vt::Cell::default()];
                let ops = row_ops(&row, size(px(8.), px(16.)), None, window);
                let runs: Vec<_> = ops.iter().filter_map(|op| match op {
                    RowOp::Text { x, line } => Some((*x, line.text.as_ref())),
                    _ => None,
                }).collect();
                assert_eq!(runs, vec![(0, text)]);
            }
            for text in ["", " ", "   "] {
                for (underline, strike) in [(false, false), (true, false), (false, true)] {
                    let row = [vt::Cell { text: text.into(), underline: underline.then_some(vt::Underline::Single), strike, ..Default::default() }];
                    let ops = row_ops(&row, size(px(8.), px(16.)), None, window);
                    assert_eq!(ops.iter().filter(|op| matches!(op, RowOp::Text { .. })).count(), usize::from(underline || strike));
                }
            }
        }).unwrap();
    }

    #[gpui::test]
    fn underlines_and_strikes_follow_the_cells_in_style_and_color(cx: &mut gpui::TestAppContext) {
        use super::*;
        use vt::{Rgb, Underline};
        let window = cx.add_window(|_, _| Empty);
        window.update(cx, |_, window, _| {
            let (fg, red, blue) = (Rgb(200, 200, 200), Rgb(255, 0, 0), Rgb(0, 0, 255));
            let cell = |text: &str, underline, underline_color| vt::Cell { text: text.into(), fg, underline, underline_color, ..Default::default() };
            let decorations = |row: &[vt::Cell], window: &mut Window| -> Vec<_> {
                row_ops(row, size(px(8.), px(16.)), None, window).iter().filter_map(|op| match op {
                    RowOp::Decoration { from, to, underline, strike } => Some((*from, *to, *underline, *strike)),
                    _ => None,
                }).collect()
            };
            // A tab of bufferline.nvim: a blank, a bar (a sprite), text, a wide character and its tail, a powerline icon.
            let mut row: Vec<_> = ["", "\u{258e}", "a", "\u{754c}", "", "\u{e0b0}"].iter().map(|t| cell(t, Some(Underline::Single), Some(red))).collect();
            row[3].wide = true;
            assert_eq!(decorations(&row, window), vec![(0, 6, Some((Underline::Single, hsla(red))), None)]);
            // A run ends where the style or the color changes; plain cells have none.
            let row = [cell("a", Some(Underline::Curly), Some(red)), cell("b", Some(Underline::Curly), None), cell("c", Some(Underline::Dashed), None), cell("d", None, None), cell("e", Some(Underline::Dashed), None)];
            assert_eq!(decorations(&row, window), vec![
                (0, 1, Some((Underline::Curly, hsla(red))), None),
                (1, 2, Some((Underline::Curly, hsla(fg))), None),
                (2, 3, Some((Underline::Dashed, hsla(fg))), None),
                (4, 5, Some((Underline::Dashed, hsla(fg))), None),
            ]);
            // Faint dims the underline with the text; a strikethrough is in the text's color.
            let struck = |c: vt::Cell| vt::Cell { strike: true, ..c };
            let faint = vt::Cell { faint: true, ..struck(cell("a", Some(Underline::Dotted), Some(red))) };
            assert_eq!(decorations(&[faint], window), vec![(0, 1, Some((Underline::Dotted, hsla(red).opacity(0.6))), Some(hsla(fg).opacity(0.6)))]);
            // Another text color joins an underline that has its own color, but not a strikethrough.
            let row = [cell("a", Some(Underline::Single), Some(red)), vt::Cell { fg: blue, ..cell("b", Some(Underline::Single), Some(red)) }];
            assert_eq!(decorations(&row, window), vec![(0, 2, Some((Underline::Single, hsla(red))), None)]);
            assert_eq!(decorations(&row.map(struck), window).len(), 2);
        }).unwrap();
    }

    #[gpui::test]
    fn ligatures_off_keeps_one_style_run_across_backgrounds(cx: &mut gpui::TestAppContext) {
        use super::*;
        let original = crate::settings::get();
        let mut settings = (*original).clone();
        settings.font_ligatures = false;
        crate::settings::set(settings);
        let mut row: Vec<_> = "a=>b 42".chars().map(|ch| vt::Cell { text: ch.to_string(), ..Default::default() }).collect();
        row[2].bg = Some(vt::Rgb(10, 20, 30));
        let window = cx.add_window(|_, _| Empty);
        window.update(cx, |_, window, _| {
            let ops = row_ops(&row, size(px(8.), px(16.)), None, window);
            let runs: Vec<_> = ops.iter().filter_map(|op| match op {
                RowOp::Text { x, line } => Some((*x, line.text.as_ref())),
                _ => None,
            }).collect();
            assert_eq!(runs, vec![(0, "a=>b 42")]);
        }).unwrap();
        crate::settings::set((*original).clone());
    }

    #[gpui::test]
    fn ligatures_break_at_the_cursor_cell(cx: &mut gpui::TestAppContext) {
        use super::*;
        let original = crate::settings::get();
        let mut settings = (*original).clone();
        settings.font_ligatures = true;
        crate::settings::set(settings);
        let row: Vec<_> = "a=>b".chars().map(|ch| vt::Cell { text: ch.to_string(), ..Default::default() }).collect();
        let window = cx.add_window(|_, _| Empty);

        window.update(cx, |_, window, _| {
            for (cursor, expected) in [
                (None, vec![(0, "a=>b")]),
                (Some(1), vec![(0, "a"), (1, "="), (2, ">b")]),
                (Some(2), vec![(0, "a="), (2, ">"), (3, "b")]),
            ] {
                let ops = row_ops(&row, size(px(8.), px(16.)), cursor, window);
                let runs: Vec<_> = ops.iter().filter_map(|op| match op {
                    RowOp::Text { x, line } => Some((*x, line.text.as_ref())),
                    _ => None,
                }).collect();
                assert_eq!(runs, expected, "cursor: {cursor:?}");
            }
        }).unwrap();
        crate::settings::set((*original).clone());
    }

    #[gpui::test]
    fn copy_on_select_can_be_turned_off(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().w(px(400.)).h(px(100.)).child(self.0.clone())
            }
        }
        cx.update(gpui_base::init);
        let original = crate::settings::get();
        let (root, cx) = cx.add_window_view(|_, cx| {
            Root(cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 5), cx)))
        });
        cx.run_until_parked();

        let drag = |root: &Entity<Root>, cx: &mut VisualTestContext| {
            root.update(cx, |root, cx| {
                root.0.update(cx, |terminal, cx| {
                    #[cfg(target_os = "linux")]
                    let primary = cx.read_from_primary().and_then(|item| item.text());
                    terminal.select(super::Select::Press, point(px(1.), px(1.)), cx);
                    terminal.select(super::Select::Drag, point(px(16.), px(1.)), cx);
                    #[cfg(target_os = "linux")]
                    assert_eq!(cx.read_from_primary().and_then(|item| item.text()), primary);
                    terminal.select(super::Select::Release, point(px(31.), px(1.)), cx);
                });
            });
            cx.run_until_parked();
        };
        root.update(cx, |root, cx| {
            root.0.update(cx, |terminal, _| terminal.grid.borrow_mut().vt.write(b"hello"));
        });

        let mut settings = (*original).clone();
        settings.copy_on_select = false;
        crate::settings::set(settings);
        cx.update(|_, app| {
            app.write_to_clipboard(ClipboardItem::new_string("unchanged".into()));
            #[cfg(target_os = "linux")]
            app.write_to_primary(ClipboardItem::new_string("primary unchanged".into()));
        });
        drag(&root, cx);
        #[cfg(target_os = "linux")]
        let selected = root.read_with(cx, |root, cx| root.0.read_with(cx, |terminal, _| terminal.grid.borrow().vt.selection_text().unwrap()));
        cx.update(|_, app| {
            assert_eq!(app.read_from_clipboard().unwrap().text().as_deref(), Some("unchanged"));
            #[cfg(target_os = "linux")]
            assert_eq!(app.read_from_primary().unwrap().text().as_deref(), Some(selected.as_str()));
        });
        let selected = root.update(cx, |root, cx| {
            root.0.update(cx, |terminal, cx| {
                let selected = terminal.grid.borrow().vt.selection_text().unwrap();
                assert!(!selected.is_empty());
                assert!(terminal.copy(cx));
                selected
            })
        });
        cx.update(|_, app| {
            assert_eq!(app.read_from_clipboard().unwrap().text().as_deref(), Some(selected.as_str()));
            #[cfg(target_os = "linux")]
            assert_eq!(app.read_from_primary().unwrap().text().as_deref(), Some(selected.as_str()));
            app.write_to_clipboard(ClipboardItem::new_string("unchanged".into()));
        });

        let mut settings = (*original).clone();
        settings.copy_on_select = true;
        crate::settings::set(settings);
        drag(&root, cx);
        let selected = root.read_with(cx, |root, cx| root.0.read_with(cx, |terminal, _| terminal.grid.borrow().vt.selection_text().unwrap()));
        assert!(!selected.is_empty());
        cx.update(|_, app| {
            assert_eq!(app.read_from_clipboard().unwrap().text().as_deref(), Some(selected.as_str()));
        });
        crate::settings::set((*original).clone());
    }

    #[gpui::test]
    fn a_click_the_program_takes_ends_the_selection(cx: &mut gpui::TestAppContext) {
        use gpui::*;

        struct Root(Entity<super::TerminalView>);
        impl Render for Root {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                div().w(px(400.)).h(px(100.)).child(self.0.clone())
            }
        }
        cx.update(gpui_base::init);
        let (root, cx) = cx.add_window_view(|_, cx| {
            Root(cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 5), cx)))
        });
        cx.run_until_parked();
        let terminal = root.read_with(cx, |root, _| root.0.clone());
        terminal.update(cx, |t, _| {
            let mut g = t.grid.borrow_mut();
            // The program tracks the mouse, and a Shift+drag selected some text.
            g.vt.write(b"\x1b[?1000hold text");
            g.vt.select(super::Select::Press, 0, 0, 0., 5., 10., 60.);
            g.vt.select(super::Select::Drag, 2, 0, 25., 5., 10., 60.);
            g.vt.select(super::Select::Release, 2, 0, 25., 5., 10., 60.);
            assert!(g.vt.mouse_tracking());
            assert!(g.vt.selection_text().is_some());
        });
        cx.simulate_mouse_down(point(px(50.), px(50.)), MouseButton::Left, Modifiers::default());
        cx.simulate_mouse_up(point(px(50.), px(50.)), MouseButton::Left, Modifiers::default());
        assert_eq!(terminal.read_with(cx, |t, _| t.grid.borrow().vt.selection_text()), None);
    }

    #[gpui::test]
    fn ligatures_break_at_selection_boundaries(cx: &mut gpui::TestAppContext) {
        use super::*;
        let original = crate::settings::get();
        let mut settings = (*original).clone();
        settings.font_ligatures = true;
        crate::settings::set(settings);
        let mut vt = Vt::new(30, 2);
        vt.write(b"a=>b");
        vt.select(Select::Press, 2, 0, 25., 5., 10., 60.);
        vt.select(Select::Drag, 3, 0, 30., 5., 10., 60.);
        vt.select(Select::Release, 3, 0, 30., 5., 10., 60.);
        assert_eq!(vt.selection_text().as_deref(), Some(">"));
        let window = cx.add_window(|_, _| Empty);

        window.update(cx, |_, window, _| {
            let ops = row_ops(&vt.frame().rows[0], size(px(8.), px(16.)), None, window);
            let runs: Vec<_> = ops.iter().filter_map(|op| match op {
                RowOp::Text { x, line } => Some((*x, line.text.as_ref())),
                _ => None,
            }).collect();
            assert_eq!(runs, vec![(0, "a="), (2, ">"), (3, "b")]);
        }).unwrap();
        crate::settings::set((*original).clone());
    }

    #[gpui::test]
    fn ligatures_keep_wide_neighbors_in_their_columns(cx: &mut gpui::TestAppContext) {
        use super::*;
        let original = crate::settings::get();
        let window = cx.add_window(|_, _| Empty);
        let mut vt = Vt::new(30, 2);
        vt.write("界->😀=>中!=x".as_bytes());
        window.update(cx, |_, window, _| {
            for (font_size, zoom) in [(10.0, 1.0), (18.0, 1.5), (24.0, 2.0)] {
                let mut settings = (*original).clone();
                settings.font_ligatures = true;
                settings.font_size = font_size;
                settings.zoom = zoom;
                crate::settings::set(settings);
                let ops = row_ops(&vt.frame().rows[0], size(px(8.), px(16.)), None, window);
                let runs: Vec<_> = ops.iter().filter_map(|op| match op {
                    RowOp::Text { x, line } => Some((*x, line.text.as_ref())),
                    _ => None,
                }).collect();
                assert_eq!(runs, vec![(0, "界"), (2, "->"), (4, "😀"), (6, "=>"), (8, "中"), (10, "!=x")]);
            }
        }).unwrap();
        crate::settings::set((*original).clone());
    }

    struct Empty;
    impl gpui::Render for Empty {
        fn render(&mut self, _: &mut gpui::Window, _: &mut gpui::Context<Self>) -> impl gpui::IntoElement {
            gpui::div()
        }
    }

    #[gpui::test]
    fn missing_icons_render_as_text_at_every_position(cx: &mut gpui::TestAppContext) {
        let window = cx.add_window(|_, _| Empty);
        window.update(cx, |_, window, _| {
            for missing in ['\u{f557}', '\u{f85a}'] {
                assert!(super::icon_glyph(missing).is_none());
                assert!(super::icon_glyph('\u{f10d}').is_some());
                for (underline, strike) in [(false, false), (true, false), (false, true), (true, true)] {
                    for text in [format!("{missing}a\u{f10d}"), format!("\u{f10d}{missing}a"), format!("a\u{f10d}{missing}")] {
                        let row: Vec<_> = text.chars().map(|c| crate::vt::Cell {
                            text: c.to_string(), underline: underline.then_some(crate::vt::Underline::Single), strike, ..Default::default()
                        }).collect();
                        let ops = super::row_ops(&row, gpui::size(gpui::px(8.0), gpui::px(16.0)), None, window);
                        let rendered: String = ops.iter().filter_map(|op| match op {
                            super::RowOp::Text { line, .. } => Some(line.text.as_ref()),
                            _ => None,
                        }).collect();
                        assert!(rendered.contains(missing), "{text:?}, underline={underline}, strike={strike}");
                        assert!(rendered.contains('\u{f10d}'));
                        assert!(!ops.iter().any(|op| matches!(op, super::RowOp::Icon { .. })));
                        let positions: Vec<_> = ops.iter().filter_map(|op| match op {
                            super::RowOp::Text { x, line } => { assert!(!line.text.is_empty()); Some(*x) }
                            super::RowOp::Icon { x, .. } => Some(*x),
                            _ => None,
                        }).collect();
                        assert!(positions.windows(2).all(|pair| pair[0] < pair[1]));
                    }
                }
            }
        }).unwrap();
    }

    #[gpui::test]
    fn icons_available_in_the_terminal_font_stay_in_one_text_run(cx: &mut gpui::TestAppContext) {
        let window = cx.add_window(|_, _| Empty);
        window.update(cx, |_, window, _| {
            // The test text system supplies every glyph in the requested font.
            for (bold, italic) in [(false, false), (true, false), (false, true)] {
                for text in ["\u{f1c0}\u{f0e7} 99.6%", "\u{f0e4} 54 t/s", "\u{f233} \u{f0e7}"] {
                    let row: Vec<_> = text.chars().map(|c| crate::vt::Cell {
                        text: c.to_string(), bold, italic, ..Default::default()
                    }).collect();
                    let ops = super::row_ops(&row, gpui::size(gpui::px(8.0), gpui::px(16.0)), None, window);
                    assert_eq!(ops.len(), 1, "{text:?}");
                    let super::RowOp::Text { x, line } = &ops[0] else { panic!("configured font was bypassed") };
                    assert_eq!(*x, 0);
                    assert_eq!(line.text.as_ref(), text);
                }
            }
        }).unwrap();
    }

    #[gpui::test]
    fn private_use_rows_always_advance(cx: &mut gpui::TestAppContext) {
        let window = cx.add_window(|_, _| Empty);
        window.update(cx, |_, window, _| {
            for code in (0xe000..=0xf8ff).chain(0xf0000..=0xf0fff) {
                let text = char::from_u32(code).unwrap().to_string();
                for decorated in [false, true] {
                    let row = [crate::vt::Cell { text: text.clone(), underline: decorated.then_some(crate::vt::Underline::Single), strike: decorated, ..Default::default() }];
                    let ops = super::row_ops(&row, gpui::size(gpui::px(8.0), gpui::px(16.0)), None, window);
                    assert_eq!(ops.iter().filter(|op| !matches!(op, super::RowOp::Decoration { .. })).count(), 1, "U+{code:X}");
                    match &ops[0] {
                        super::RowOp::Text { x, line } => { assert_eq!(*x, 0); assert_eq!(line.text.as_ref(), text); }
                        super::RowOp::Icon { x, .. } => assert_eq!(*x, 0),
                        super::RowOp::Sprite { x, text: rendered, .. } => { assert_eq!(*x, 0); assert_eq!(*rendered, text); }
                        _ => panic!("PUA cell was not rendered: U+{code:X}"),
                    }
                }
            }
        }).unwrap();
    }

    #[test]
    fn clipboard_tiff_and_bmp_become_png() {
        use super::{paste_image_bytes, ImageFormat};
        let original = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(2, 3, image::Rgba([12, 34, 56, 255])));
        for (source, format) in [(image::ImageFormat::Tiff, ImageFormat::Tiff), (image::ImageFormat::Bmp, ImageFormat::Bmp)] {
            let mut encoded = std::io::Cursor::new(Vec::new());
            original.write_to(&mut encoded, source).unwrap();
            let (format, bytes) = paste_image_bytes(format, encoded.get_ref()).unwrap();
            assert_eq!(format, ImageFormat::Png);
            assert_eq!(image::guess_format(&bytes).unwrap(), image::ImageFormat::Png);
            assert_eq!(image::load_from_memory(&bytes).unwrap().to_rgba8(), original.to_rgba8());
        }
        assert!(paste_image_bytes(ImageFormat::Tiff, b"broken").is_none());
        let (_, bytes) = paste_image_bytes(ImageFormat::Jpeg, b"unchanged").unwrap();
        assert!(matches!(bytes, std::borrow::Cow::Borrowed(_)));
        assert_eq!(&*bytes, b"unchanged");
    }

    #[test]
    fn a_titles_spinner_is_not_part_of_it() {
        use super::shown_title;
        assert_eq!(shown_title("\u{2733} Fix the tests"), "Fix the tests", "Claude Code's");
        assert_eq!(shown_title("\u{280b} working"), "working", "braille");
        assert_eq!(shown_title("\u{25d0} \u{2733}  two of them"), "two of them");
        assert_eq!(shown_title("~/Projects/herdr"), "~/Projects/herdr", "a folder keeps its ~");
        assert_eq!(shown_title("\u{03c0} - pi"), "\u{03c0} - pi", "a letter is no spinner");
        assert_eq!(shown_title("\u{2733}"), "\u{2733}", "nothing after it: kept");
        assert_eq!(shown_title("\u{2713} build"), "\u{2713} build", "a status icon stays");
        assert_eq!(shown_title("\u{2717} build"), "\u{2717} build");
    }

    #[test]
    fn a_spinner_after_a_short_prefix_is_not_part_of_it() {
        use super::shown_title;
        assert_eq!(shown_title("\u{03c0} \u{2839} fix the tests"), "\u{03c0} fix the tests", "omp's");
        assert_eq!(shown_title("\u{03c0} \u{2827} fix the tests"), "\u{03c0} fix the tests", "every frame alike");
        assert_eq!(shown_title("\u{03c0} \u{2839}"), "\u{03c0}", "nothing after it");
        assert_eq!(shown_title("\u{2839} fix the tests"), "fix the tests", "codex's, in front");
        assert_eq!(shown_title("\u{2733} Fix the tests"), "Fix the tests", "Claude Code's");
        assert_eq!(shown_title("repo \u{00b7} branch"), "repo \u{00b7} branch", "a middle dot between words stays");
        assert_eq!(shown_title("\u{03c0} \u{00b7} task"), "\u{03c0} \u{00b7} task", "only braille after a prefix");
        assert_eq!(shown_title("herdr \u{2839} task"), "herdr \u{2839} task", "a word is no prefix");
        assert_eq!(shown_title("\u{2839}"), "\u{2839}", "only a spinner: kept");
        assert_eq!(shown_title("\u{2839} \u{2838}"), "\u{2839} \u{2838}");
    }

    use super::key_bytes;
    use crate::vt::Vt;
    use gpui::{KeyDownEvent, Keystroke, Modifiers};

    #[test]
    fn mouse_modifiers_reach_clicks_drags_and_wheels_in_each_encoding() {
        use ghostty_sys::*;
        let size = (80, 24, 10.0, 20.0);
        for mode in [0, 1005, 1006, 1015, 1016] {
            for (mods, bits) in [
                (Modifiers::default(), 0),
                (Modifiers { shift: true, ..Modifiers::default() }, 4),
                (Modifiers { alt: true, ..Modifiers::default() }, 8),
                (Modifiers { control: true, ..Modifiers::default() }, 16),
                (Modifiers { shift: true, alt: true, control: true, ..Modifiers::default() }, 28),
            ] {
                let mut vt = Vt::new(80, 24);
                vt.write(b"\x1b[?1002h");
                if mode != 0 {
                    vt.write(format!("\x1b[?{mode}h").as_bytes());
                }
                let expected = |button: u8, release, x: u8| match mode {
                    1006 => format!("\x1b[<{};{};2{}", button + bits, x / 10 + 1, if release { 'm' } else { 'M' }).into_bytes(),
                    1016 => format!("\x1b[<{};{x};25{}", button + bits, if release { 'm' } else { 'M' }).into_bytes(),
                    1015 => format!("\x1b[{};{};2M", if release { 3 } else { button } + bits + 32, x / 10 + 1).into_bytes(),
                    _ => vec![0x1b, b'[', b'M', if release { 3 } else { button } + bits + 32, x / 10 + 33, 34],
                };
                for (action, button, release, x) in [
                    (GHOSTTY_MOUSE_ACTION_PRESS, 0, false, 15),
                    (GHOSTTY_MOUSE_ACTION_MOTION, 32, false, 25),
                    (GHOSTTY_MOUSE_ACTION_RELEASE, 0, true, 25),
                ] {
                    assert_eq!(
                        vt.encode_mouse(action, Some(GHOSTTY_MOUSE_BUTTON_LEFT), super::mouse_mods(mods), x as f32, 25.0, size, true),
                        expected(button, release, x),
                        "mode {mode}, modifiers {bits}, action {action}",
                    );
                }
                let wheels = super::scroll_mouse_bytes(&mut vt, gpui::point(1, 1), mods, 15.0, 25.0, size);
                assert_eq!(wheels, [expected(64, false, 15), expected(66, false, 15)].concat(), "mode {mode}, modifiers {bits}");
            }
        }
    }

    #[test]
    fn scroll_speed_accumulates_wheel_and_trackpad_remainders_in_mouse_reports() {
        use gpui::{point, px, size, ScrollDelta, TouchPhase};
        let cell = size(px(10.0), px(20.0));
        for (delta, expected) in [
            (ScrollDelta::Lines(point(0.0, 1.0)), if cfg!(target_os = "macos") { vec![1, 2, 1, 2] } else { vec![0, 1, 0, 1] }),
            (ScrollDelta::Pixels(point(px(0.0), px(10.0))), vec![0, 0, 0, 1]),
        ] {
            let mut scrolled = point(0.0, 0.0);
            let mut vt = Vt::new(80, 24);
            vt.write(b"\x1b[?1000h\x1b[?1006h");
            for count in expected {
                let steps = super::scroll_delta_steps(&mut scrolled, delta, TouchPhase::Moved, cell, 80, 24, 0.5);
                assert_eq!(steps, point(0, count));
                assert_eq!(super::scroll_mouse_bytes(&mut vt, steps, Modifiers::default(), 15.0, 25.0, (80, 24, 10.0, 20.0)),
                    b"\x1b[<64;2;2M".repeat(count as usize));
            }
        }
        // Ghostty's multiplier affects the vertical axis only.
        let mut scrolled = point(0.0, 0.0);
        assert_eq!(super::scroll_delta_steps(&mut scrolled, ScrollDelta::Lines(point(1.0, 0.0)), TouchPhase::Moved, cell, 80, 24, 0.5), point(1, 0));
        assert_eq!(super::scroll_delta_steps(&mut scrolled, ScrollDelta::Pixels(point(px(10.0), px(-40.0))), TouchPhase::Moved, cell, 80, 24, 0.5), point(1, -1));
    }

    #[test]
    fn adjusted_cell_width_rounds_half_pixels_like_ghostty() {
        for (width, multiplier, expected) in [
            (10.0, 0.95, 10.0), (14.0, 0.95, 13.0), (16.0, 0.95, 15.0), (10.0, 1.05, 11.0),
            (30.0, 1.05, 32.0), (50.0, 1.05, 53.0), (50.0, 1.15, 57.0), (45.0, 1.3, 59.0), (8.0, 1.0, 8.0),
        ] {
            assert_eq!(super::adjusted_cell_width(width, multiplier), expected, "{width} x {multiplier}");
        }
    }

    #[test]
    fn adjusted_rows_split_odd_pixels_like_ghostty() {
        assert_eq!(super::adjusted_cell_height(20.0, 20.0, 0.1, 1.3), (26.0, 3.0));
        assert_eq!(super::adjusted_cell_height(21.0, 21.0, 0.1, 2.0), (42.0, 11.0));
        assert_eq!(super::adjusted_cell_height(21.0, 21.0, -0.1, 2.0), (42.0, 10.0));
        assert_eq!(super::adjusted_cell_height(21.0, 21.0, 0.1, 0.8), (17.0, -2.0));
    }

    #[test]
    fn touchpad_moves_add_up_to_whole_lines() {
        use gpui::TouchPhase::*;
        let mut s = 0.0;
        assert_eq!(super::scroll_steps(&mut s, Started, 0.0, 40.0), 0);
        let total: i32 = (0..12).map(|_| super::scroll_steps(&mut s, Moved, 0.25, 40.0)).sum();
        assert_eq!(total, 3, "twelve quarter lines: not twelve lines");
        assert_eq!(super::scroll_steps(&mut s, Started, 0.0, 40.0), 0);
        assert_eq!(super::scroll_steps(&mut s, Moved, -0.5, 40.0), 0, "a new gesture forgets the last one's leftover");
        assert_eq!(super::scroll_steps(&mut s, Moved, -0.6, 40.0), -1);
    }

    #[test]
    fn horizontal_and_vertical_scroll_report_sgr_wheel_buttons() {
        use gpui::{point, px, size, ScrollDelta, TouchPhase};
        let mut vt = Vt::new(80, 24);
        vt.write(b"\x1b[?1000h\x1b[?1006h");
        let cell = size(px(10.0), px(20.0));
        let mut scrolled = point(0.0, 0.0);
        for (delta, expected) in [
            (point(10.0, 0.0), b"\x1b[<66;2;2M".as_slice()),
            (point(-10.0, 0.0), b"\x1b[<67;2;2M".as_slice()),
            (point(0.0, 20.0), b"\x1b[<64;2;2M".as_slice()),
            (point(0.0, -20.0), b"\x1b[<65;2;2M".as_slice()),
            (point(-10.0, 20.0), b"\x1b[<64;2;2M\x1b[<67;2;2M".as_slice()),
        ] {
            let steps = super::scroll_delta_steps(&mut scrolled, ScrollDelta::Pixels(point(px(delta.x), px(delta.y))), TouchPhase::Moved, cell, 80, 24, 1.0);
            assert_eq!(super::scroll_mouse_bytes(&mut vt, steps, Modifiers::default(), 15.0, 25.0, (80, 24, 10.0, 20.0)), expected);
        }
        let steps = super::scroll_delta_steps(&mut scrolled, ScrollDelta::Lines(point(1.0, -1.0)), TouchPhase::Moved, cell, 80, 24, 1.0);
        let count = if cfg!(target_os = "macos") { 3 } else { 1 };
        assert_eq!(steps, point(1, -count));
        assert_eq!(super::scroll_mouse_bytes(&mut vt, steps, Modifiers::default(), 15.0, 25.0, (80, 24, 10.0, 20.0)), [b"\x1b[<65;2;2M".repeat(count as usize), b"\x1b[<66;2;2M".to_vec()].concat());
    }

    #[test]
    fn scroll_axes_accumulate_independently_and_reset_together() {
        use gpui::{point, px, size, ScrollDelta, TouchPhase::*};
        let mut scrolled = point(0.0, 0.0);
        let mut steps = |phase, x, y| super::scroll_delta_steps(&mut scrolled, ScrollDelta::Pixels(point(px(x), px(y))), phase, size(px(10.0), px(20.0)), 80, 24, 1.0);
        assert_eq!(steps(Moved, 6.0, 8.0), point(0, 0));
        assert_eq!(steps(Moved, 5.0, 8.0), point(1, 0));
        assert_eq!(steps(Moved, 0.0, 8.0), point(0, 1));
        assert_eq!(steps(Started, 0.0, 0.0), point(0, 0));
        assert_eq!(steps(Moved, -9.0, -19.0), point(0, 0));
        assert_eq!(steps(Moved, -2.0, -2.0), point(-1, -1));
        assert_eq!(steps(Ended, 100.0, 100.0), point(0, 0));
    }

    #[test]
    fn macos_wheel_events_scroll_as_in_ghostty() {
        use super::macos_wheel_steps as steps;
        assert_eq!(steps(0.1), 3, "a slow notch");
        assert_eq!(steps(-0.1), -3);
        assert_eq!(steps(1.5), 4, "a fast spin's tick, its half line dropped");
        assert_eq!(steps(0.0), 0);
    }

    #[test]
    fn alternate_screen_padding_ignores_short_highlights_and_preserves_bands() {
        use super::*;
        use GridEdge::*;
        let mut vt = Vt::new(12, 10);
        let base = Rgb(24, 87, 149);
        let band = Rgb(65, 43, 21);
        let full = [(Top, 0..12, hsla(base)), (Bottom, 0..12, hsla(base)), (Left, 0..10, hsla(base)), (Right, 0..10, hsla(base))];
        let runs = |vt: &mut Vt| {
            let frame = vt.frame();
            let mut runs = Vec::new();
            if frame.alt_screen {
                padding_runs(&frame, padding_background(&frame, None).flatten(), |edge, cells, color| runs.push((edge, cells, color)));
            }
            runs
        };
        assert!(runs(&mut vt).is_empty());

        vt.write(b"\x1b[?1049h");
        let fill = |vt: &mut Vt| {
            for row in 1..=10 {
                vt.write(format!("\x1b[{row};1H\x1b[48;2;24;87;149m\x1b[2K").as_bytes());
            }
            vt.write(b"\x1b[0m");
        };
        for (row, col) in [(1, 1), (4, 1), (7, 1), (5, 12), (1, 8), (10, 8)] {
            fill(&mut vt);
            vt.write(format!("\x1b[{row};{col}H\x1b[38;2;65;43;21;7m \x1b[0m").as_bytes());
            assert_eq!(runs(&mut vt), full);
        }
        vt.write(b"\x1b[1;5H\x1b[48;2;65;43;21m   \x1b[0m");
        assert_eq!(runs(&mut vt), full);
        vt.select_at(Some(vt::CellPosition { row: 0, col: 0 }), None, "cell").unwrap();
        assert!(vt.frame().rows[0][0].selection_bg.is_some());
        assert_eq!(runs(&mut vt), full);

        fill(&mut vt);
        vt.write(b"\x1b[10;1H\x1b[48;2;65;43;21m\x1b[2K\x1b[0m");
        assert_eq!(runs(&mut vt), [
            (Top, 0..12, hsla(base)), (Bottom, 0..12, hsla(band)),
            (Left, 0..9, hsla(base)), (Left, 9..10, hsla(band)),
            (Right, 0..9, hsla(base)), (Right, 9..10, hsla(band)),
        ]);
        vt.write(b"\x1b[?1049l");
        assert!(runs(&mut vt).is_empty());
    }

    #[test]
    fn the_base_color_stays_through_small_changes_in_coverage() {
        use super::*;
        let mut vt = Vt::new(10, 10);
        let blue = Some(Rgb(24, 87, 149));
        vt.write(b"\x1b[?1049h");
        for row in 1..=7 {
            vt.write(format!("\x1b[{row};1H\x1b[48;2;24;87;149m\x1b[2K").as_bytes());
        }
        let mut base = padding_background(&vt.frame(), None);
        assert_eq!(base, None);
        vt.write(b"\x1b[8;1H\x1b[48;2;24;87;149m\x1b[2K");
        base = padding_background(&vt.frame(), base);
        assert_eq!(base, Some(blue));
        for _ in 0..3 {
            vt.write(b"\x1b[8;1H\x1b[49m\x1b[2K");
            base = padding_background(&vt.frame(), base);
            assert_eq!(base, Some(blue));
            vt.write(b"\x1b[8;1H\x1b[48;2;24;87;149m\x1b[2K");
            base = padding_background(&vt.frame(), base);
            assert_eq!(base, Some(blue));
        }
        vt.write(b"\x1b[7;1H\x1b[49m\x1b[2K\x1b[8;1H\x1b[2K");
        base = padding_background(&vt.frame(), base);
        assert_eq!(base, None);
        vt.write(b"\x1b[7;1H\x1b[48;2;24;87;149m\x1b[2K");
        assert_eq!(padding_background(&vt.frame(), base), None);
    }

    #[test]
    fn periodic_scrolling_rows_keep_the_majority_background() {
        use super::*;
        let mut vt = Vt::new(100, 80);
        vt.write(b"\x1b[?1049h");
        let draw_row = |vt: &mut Vt, row, logical_row| {
            let sgr = if logical_row % 5 == 3 { "173;55;79" } else { "24;87;149" };
            vt.write(format!("\x1b[{row};1H\x1b[48;2;{sgr}m\x1b[2K").as_bytes());
        };
        for row in 1..=80 {
            draw_row(&mut vt, row, row);
        }
        let blue = Some(Some(Rgb(24, 87, 149)));
        assert_eq!(padding_background(&vt.frame(), None), blue);
        for offset in 1..=5 {
            vt.write(b"\x1b[1S");
            draw_row(&mut vt, 80, 80 + offset);
            assert_eq!(padding_background(&vt.frame(), blue), blue);
            assert_eq!(padding_background(&vt.frame(), None), blue);
        }
    }

    #[test]
    fn a_centered_popup_keeps_the_color_around_it() {
        use super::*;
        let mut vt = Vt::new(100, 40);
        vt.write(b"\x1b[?1049h\x1b[48;2;24;87;149m\x1b[2J");
        let blue = Some(Some(Rgb(24, 87, 149)));
        let base = padding_background(&vt.frame(), None);
        assert_eq!(base, blue);
        let popup = " ".repeat(90);
        for row in 4..=37 {
            vt.write(format!("\x1b[{row};6H\x1b[48;2;173;55;79m{popup}").as_bytes());
        }
        let frame = vt.frame();
        assert_eq!(padding_background(&frame, None), None);
        assert_eq!(padding_background(&frame, base), blue);
    }

    #[test]
    fn a_tab_line_continues_around_short_accents_and_into_the_corner() {
        use super::*;
        use GridEdge::*;
        let mut vt = Vt::new(14, 8);
        vt.write(b"\x1b[?1049h\x1b[48;2;24;87;149m\x1b[2J\x1b[1;1H\x1b[48;2;173;55;79m\x1b[2K");
        vt.write(b"\x1b[1;7H\x1b[48;2;232;174;59m \x1b[1;14H\x1b[48;2;232;174;59mX");
        let frame = vt.frame();
        let blue = Rgb(24, 87, 149);
        let pink = hsla(Rgb(173, 55, 79));
        let mut runs = Vec::new();
        padding_runs(&frame, Some(blue), |edge, cells, color| runs.push((edge, cells, color)));
        assert_eq!(runs, [
            (Top, 0..14, pink), (Bottom, 0..14, hsla(blue)),
            (Left, 0..1, pink), (Left, 1..8, hsla(blue)),
            (Right, 0..1, pink), (Right, 1..8, hsla(blue)),
        ]);
    }

    #[test]
    fn a_mixed_screen_keeps_the_default_background() {
        use super::*;
        let mut vt = Vt::new(8, 6);
        vt.write(b"\x1b[?1049h\x1b[1;1H\x1b[42m\x1b[2K\x1b[6;1H\x1b[41m\x1b[2K\x1b[0m");
        let frame = vt.frame();
        assert_eq!(padding_background(&frame, None), None);
        let mut runs = Vec::new();
        padding_runs(&frame, None, |edge, cells, color| runs.push((edge, cells, color)));
        assert_eq!(runs, [
            (GridEdge::Top, 0..8, hsla(vt::theme().palette16[2])),
            (GridEdge::Bottom, 0..8, hsla(vt::theme().palette16[1])),
            (GridEdge::Left, 0..1, hsla(vt::theme().palette16[2])),
            (GridEdge::Left, 5..6, hsla(vt::theme().palette16[1])),
            (GridEdge::Right, 0..1, hsla(vt::theme().palette16[2])),
            (GridEdge::Right, 5..6, hsla(vt::theme().palette16[1])),
        ]);
    }

    #[test]
    fn the_scroll_thumb_maps_the_viewport_into_its_track() {
        use super::scrollbar_thumb as thumb;
        // No scrollback: no thumb.
        assert_eq!(thumb(40, 0, 40, 100.0, 4.0), None);
        // Half the scrollable area visible: a half-height thumb at the top.
        assert_eq!(thumb(80, 0, 40, 100.0, 4.0), Some((0.0, 50.0)));
        // At the bottom it reaches the track's end.
        assert_eq!(thumb(80, 40, 40, 100.0, 4.0), Some((50.0, 50.0)));
        // A huge scrollback still leaves a grabbable thumb.
        assert_eq!(thumb(10_000, 0, 40, 100.0, 4.0), Some((0.0, 4.0)));
    }

    #[test]
    fn scrollbar_lane_survives_zero_and_small_padding_without_resizing() {
        use gpui::{point, px, size, Bounds};
        let bounds = Bounds::new(point(px(20.0), px(30.0)), size(px(400.0), px(200.0)));
        for padding in [0.0, 1.0, 2.0, 14.0] {
            for remainder in [0.0, 0.5, 7.0] {
                let origin = bounds.origin + point(px(padding), px(padding));
                let width = px(400.0 - padding * 2.0 - remainder);
                let lane = super::scrollbar_lane(bounds, origin, width, px(160.0));
                assert!(lane.size.width >= px(8.0));
                assert_eq!(lane.origin.x + lane.size.width, px(420.0));
                assert_eq!(lane.origin.y, origin.y);
                assert_eq!(lane.size.height, px(160.0));
            }
        }
    }

    #[test]
    fn track_click_centers_the_thumb_and_preserves_a_thumb_grab() {
        use super::{scrollbar_grab_at as grab, scrollbar_row_at as row_at, scrollbar_thumb as thumb};
        let (top, len) = thumb(1000, 800, 40, 100.0, 4.0).unwrap();
        assert_eq!(grab(top, len, top + 1.0), 1.0);
        let offset = grab(top, len, 50.0);
        assert_eq!(offset, len / 2.0);
        assert_eq!(row_at(1000, 40, 100.0, 4.0, 50.0 - offset), 480);
        assert_eq!(row_at(1000, 40, 100.0, 4.0, -offset), 0);
        assert_eq!(row_at(1000, 40, 100.0, 4.0, 100.0 - offset), 960);
    }

    #[test]
    fn a_scroll_thumb_drag_round_trips_to_a_row() {
        use super::{scrollbar_row_at as row_at, scrollbar_thumb as thumb};
        let (track, min) = (100.0, 4.0);
        // The track's ends are the scrollback's ends.
        assert_eq!(row_at(80, 40, track, min, 0.0), 0);
        assert_eq!(row_at(80, 40, track, min, track), 40);
        // A thumb's painted top reads back as its own offset.
        let (top, _) = thumb(80, 25, 40, track, min).unwrap();
        assert_eq!(row_at(80, 40, track, min, top), 25);
    }

    #[test]
    fn a_file_the_core_refuses_is_named_with_its_reason() {
        use super::{put_answer, refusal_notice};
        assert_eq!(put_answer(br#"{"path":"/tmp/a b.png"}"#, b""), Ok("/tmp/a b.png".to_owned()));
        let big = br#"{"error":{"hint":"see `hc schema`","kind":"invalid_params","message":"too big to send to studio (16 MB at most)"}}"#;
        let why = put_answer(b"", big).unwrap_err();
        assert_eq!(why, "too big to send to studio (16 MB at most)");
        assert_eq!(put_answer(b"", b"no such machine\n"), Err("no such machine".to_owned()));
        assert_eq!(refusal_notice(&[]), None);
        assert_eq!(refusal_notice(&[("clip.mp4".into(), why.clone())]), Some(("Couldn't send clip.mp4".into(), why.clone())));
        let two = refusal_notice(&[("a.mp4".into(), why.clone()), ("b.mov".into(), why.clone())]).unwrap();
        assert_eq!(two.0, "Couldn't send 2 files");
        assert_eq!(two.1, why);
    }

    #[test]
    #[cfg(not(windows))]
    fn a_screenshot_thumbnail_is_staged_where_a_pane_can_read_it() {
        use super::{is_temporary_screenshot, stage_temporary_screenshot};
        let root = std::env::temp_dir().join(format!("herdr-drop-test-{}", std::process::id()));
        let thumbnail = root.join("T/TemporaryItems/NSIRD_screencaptureui_vKTdfp/Screenshot 2026-10-16 at 2.09.54 PM.png");
        std::fs::create_dir_all(thumbnail.parent().unwrap()).unwrap();
        std::fs::write(&thumbnail, b"\x89PNG\r\n\x1a\nrest").unwrap();
        assert!(is_temporary_screenshot(&thumbnail));
        let staged = stage_temporary_screenshot(std::slice::from_ref(&thumbnail)).expect("staged");
        assert_eq!(staged.len(), 1);
        assert!(staged[0].starts_with(std::env::temp_dir().join("herdr-drops")));
        assert_ne!(staged[0], thumbnail);
        assert_eq!(std::fs::read(&staged[0]).unwrap(), b"\x89PNG\r\n\x1a\nrest");
        std::fs::remove_dir_all(&root).ok();
        std::fs::remove_file(&staged[0]).ok();
    }

    #[test]
    #[cfg(not(windows))]
    fn other_drops_are_left_alone() {
        use super::{is_temporary_screenshot, stage_temporary_screenshot};
        // A saved screenshot is readable by the pane's processes.
        assert!(!is_temporary_screenshot(&std::path::PathBuf::from("/Users/me/Desktop/Screenshot.png")));
        // A look-alike directory, the wrong parent, and a relative path.
        assert!(!is_temporary_screenshot(&std::path::PathBuf::from("/T/TemporaryItems/NSIRDx/a.png")));
        assert!(!is_temporary_screenshot(&std::path::PathBuf::from("/T/Items/NSIRD_screencaptureui_x/a.png")));
        assert!(!is_temporary_screenshot(&std::path::PathBuf::from("TemporaryItems/NSIRD_x/a.png")));
        // One file at a time: a multi-file drop keeps its paths.
        let many = vec![std::path::PathBuf::from("/a.png"), std::path::PathBuf::from("/b.png")];
        assert!(stage_temporary_screenshot(&many).is_none());
        // A file that is not an image is not staged either.
        let notes = std::env::temp_dir().join("T/TemporaryItems/NSIRD_x/notes.txt");
        std::fs::create_dir_all(notes.parent().unwrap()).unwrap();
        std::fs::write(&notes, b"hello").unwrap();
        assert!(stage_temporary_screenshot(std::slice::from_ref(&notes)).is_none());
        std::fs::remove_dir_all(notes.parent().unwrap().parent().unwrap()).ok();
    }

    #[test]
    fn copied_files_paste_as_files_not_their_bare_path_text() {
        use gpui::{ClipboardEntry, ClipboardItem, ExternalPaths};
        let shot = std::path::PathBuf::from("/Users/me/Library/Application Support/clip/file-1.png");
        let item = ClipboardItem {
            entries: vec![
                ClipboardEntry::ExternalPaths(ExternalPaths(smallvec::smallvec![shot.clone()])),
                ClipboardItem::new_string(shot.to_string_lossy().into_owned()).entries.remove(0),
            ],
        };
        assert_eq!(super::copied_files(&item), Some(vec![shot]));
        assert_eq!(super::copied_files(&ClipboardItem::new_string("hello".into())), None);
    }

    /// A key as the OS hands it over: "shift-;" with what it typed (":"), as
    /// GPUI reports it on Linux and macOS.
    fn press(spec: &str, typed: Option<&str>) -> KeyDownEvent {
        let mut parts: Vec<&str> = spec.split('-').collect();
        let key = parts.pop().unwrap_or_default();
        let key = if key.is_empty() { "-" } else { key };
        let has = |m: &str| parts.contains(&m);
        KeyDownEvent {
            keystroke: Keystroke {
                modifiers: Modifiers { control: has("ctrl"), alt: has("alt"), shift: has("shift"), platform: has("cmd"), function: false },
                key: key.into(),
                key_char: typed.map(str::to_owned),
                #[cfg(target_os = "macos")]
                unshifted_key: None,
                #[cfg(target_os = "macos")]
                option_side: None,
            },
            is_held: false,
            prefer_character_input: false,
        }
    }

    #[test]
    fn synthetic_keys_follow_the_terminal_keyboard_mode() {
        for (setup, ctrl_b, shift_1, left) in [
            (b"".as_slice(), b"\x02".as_slice(), b"!".as_slice(), b"\x1b[D".as_slice()),
            (b"\x1b[>1u", b"\x1b[98;5u", b"!", b"\x1b[D"),
            (b"\x1b[>9u", b"\x1b[98;5u", b"\x1b[49;2u", b"\x1b[D"),
            (b"\x1b[?1h", b"\x02", b"!", b"\x1bOD"),
        ] {
            let mut vt = Vt::new(20, 3);
            vt.write(setup);
            for (spec, expected) in [("ctrl-b", ctrl_b), ("shift-1", shift_1), ("left", left)] {
                let event = super::synthetic_key(spec).unwrap();
                assert_eq!(super::key_bytes_with_alt_override(&mut vt, &event, true).as_deref(), Some(expected), "{spec}, setup={setup:?}");
            }
        }
        for spec in ["ctrl-frobnicate", "ctrl-b ctrl-b", "b->text", ""] {
            assert!(super::synthetic_key(spec).unwrap_err().contains("unknown terminal key"));
        }
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn synthetic_alt_keys_stay_alt_regardless_of_option_setting() {
        use gpui_macos::OptionAsAlt;
        use super::key_bytes_with_alt_override;
        let _guard = OPTION_AS_ALT_TEST_LOCK.lock().unwrap();
        let event = super::synthetic_key("alt-b").unwrap();
        for option in [OptionAsAlt::Left, OptionAsAlt::Right, OptionAsAlt::Both, OptionAsAlt::None] {
            gpui_macos::set_option_as_alt(Some(option));
            let mut vt = Vt::new(20, 3);
            assert_eq!(key_bytes_with_alt_override(&mut vt, &event, true).unwrap(), b"\x1bb", "{option:?}");
            vt.write(b"\x1b[>1u");
            assert_eq!(key_bytes_with_alt_override(&mut vt, &event, true).unwrap(), b"\x1b[98;3u", "{option:?}");
            if option == OptionAsAlt::None {
                assert_eq!(key_bytes(&mut vt, &press("alt-b", Some("∫"))).unwrap(), "∫".as_bytes());
            }
        }
    }

    #[test]
    fn synthetic_keys_follow_win32_input_mode() {
        let mut vt = Vt::new(20, 3);
        vt.write(b"\x1b[?9001h");
        let enter = super::synthetic_key("shift-enter").unwrap();
        assert_eq!(super::key_bytes_with_alt_override(&mut vt, &enter, true).unwrap(), b"\x1b[13;28;13;1;16;1_\x1b[13;28;13;0;16;1_");
        vt.write(b"\x1b[>1u");
        assert_eq!(super::key_bytes_with_alt_override(&mut vt, &enter, true).unwrap(), b"\x1b[13;2u");
    }

    #[test]
    fn ctrl_v_clipboard_text_follows_platform_paste_convention() {
        let mut vt = Vt::new(20, 3);
        assert_eq!(super::paste_image_fallback(&mut vt, None).unwrap(), b"\x16");
        for bracketed in [false, true] {
            vt.write(if bracketed { b"\x1b[?2004h" } else { b"\x1b[?2004l" });
            let bytes = super::paste_image_fallback(&mut vt, Some("paste-probe")).unwrap();
            let expected = if cfg!(windows) { vt.paste_bytes("paste-probe") } else { vec![0x16] };
            assert_eq!(bytes, expected);
        }
    }

    #[cfg(target_os = "macos")]
    static OPTION_AS_ALT_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    #[cfg(target_os = "macos")]
    fn option_as_alt_encodes_legacy_and_kitty_shortcuts() {
        let _guard = OPTION_AS_ALT_TEST_LOCK.lock().unwrap();
        gpui_macos::set_option_as_alt(Some(gpui_macos::OptionAsAlt::Both));
        let mut vt = Vt::new(20, 3);
        for (key, text, bytes) in [("alt-p", "p", b"\x1bp"), ("alt-e", "e", b"\x1be"), ("alt-b", "b", b"\x1bb")] {
            assert_eq!(key_bytes(&mut vt, &press(key, Some(text))).unwrap(), bytes);
        }
        vt.write(b"\x1b[>1u");
        assert_eq!(key_bytes(&mut vt, &press("alt-e", Some("e"))).unwrap(), b"\x1b[101;3u");
        vt.write(b"\x1b[<u");
        gpui_macos::set_option_as_alt(Some(gpui_macos::OptionAsAlt::None));
        assert_eq!(key_bytes(&mut vt, &press("alt-p", Some("π"))).unwrap(), "π".as_bytes());
        for setup in [b"".as_slice(), b"\x1b[>1u"] {
            let mut vt = Vt::new(20, 3);
            vt.write(setup);
            for (key, text) in [
                ("alt-shift-2", "@"), ("alt-l", "@"), ("alt-5", "["),
                ("alt-6", "]"), ("alt-7", "|"), ("alt-8", "{"),
                ("alt-9", "}"), ("alt-shift-7", "\\"), ("alt-n", "~"),
            ] {
                assert_eq!(key_bytes(&mut vt, &press(key, Some(text))).unwrap(), text.as_bytes(), "{key}, mode={setup:?}");
            }
            assert_eq!(key_bytes(&mut vt, &press("alt-left", None)).unwrap(), b"\x1b[1;3D");
        }
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn option_sides_encode_shortcuts_and_native_text() {
        use gpui::OptionSide;
        use gpui_macos::OptionAsAlt;
        let _guard = OPTION_AS_ALT_TEST_LOCK.lock().unwrap();
        for setting in [OptionAsAlt::Left, OptionAsAlt::Right] {
            gpui_macos::set_option_as_alt(Some(setting));
            for side in [OptionSide::Left, OptionSide::Right, OptionSide::Both] {
                let as_alt = side == OptionSide::Both || matches!((setting, side), (OptionAsAlt::Left, OptionSide::Left) | (OptionAsAlt::Right, OptionSide::Right));
                for kitty in [false, true] {
                    let mut vt = Vt::new(20, 3);
                    if kitty { vt.write(b"\x1b[>1u"); }
                    for native in ["π", "@"] {
                        let mut event = press("alt-p", Some(if as_alt { "p" } else { native }));
                        event.keystroke.option_side = Some(side);
                        let expected = if as_alt {
                            if kitty { b"\x1b[112;3u".as_slice() } else { b"\x1bp".as_slice() }
                        } else { native.as_bytes() };
                        assert_eq!(key_bytes(&mut vt, &event).unwrap(), expected);
                        // Shortcut-prefix replay must retain the original Option side.
                        let mut replay = event.clone();
                        replay.prefer_character_input = true;
                        assert_eq!(key_bytes(&mut vt, &replay).unwrap(), expected);
                    }
                    let mut arrow = press("alt-left", None);
                    arrow.keystroke.option_side = Some(side);
                    assert_eq!(key_bytes(&mut vt, &arrow).unwrap(), b"\x1b[1;3D");
                }
            }
        }
        gpui_macos::set_option_as_alt(Some(OptionAsAlt::None));
    }

    #[test]
    fn replayed_shortcut_prefixes_keep_terminal_encoding() {
        let modes: [(&[u8], &[u8], &[u8]); 6] = [
            (b"", b"\x0b", b"a"),
            (b"\x1b[>1u", b"\x1b[107;5u", b"a"),
            (b"\x1b[>9u", b"\x1b[107;5u", b"\x1b[97u"),
            (b"\x1b[?9001h", b"\x0b", b"a"),
            (b"\x1b[?9001h\x1b[>1u", b"\x1b[107;5u", b"a"),
            (b"\x1b[?9001h\x1b[>9u", b"\x1b[107;5u", b"\x1b[97u"),
        ];
        for (setup, control_k, letter_a) in modes {
            let mut vt = Vt::new(20, 3);
            vt.write(setup);
            // replay_pending_input clones the original keystroke and sets
            // prefer_character_input, even for non-character shortcuts.
            for (spec, text, expected) in [
                ("ctrl-k", None, control_k),
                ("ctrl-k", Some("k"), control_k),
                ("a", Some("a"), letter_a),
            ] {
                let mut replay = press(spec, text);
                replay.prefer_character_input = true;
                assert_eq!(key_bytes(&mut vt, &replay).as_deref(), Some(expected), "{spec}");
            }
        }
    }

    /// Every row is what Ghostty sends for that key in that mode. A change in
    /// how we describe keys to libghostty shows up here, not in someone's
    /// editor.
    #[test]
    fn keys_send_what_ghostty_sends() {
        #[cfg(target_os = "macos")]
        let _guard = OPTION_AS_ALT_TEST_LOCK.lock().unwrap();
        #[cfg(target_os = "macos")]
        gpui_macos::set_option_as_alt(Some(gpui_macos::OptionAsAlt::None));
        // Herdr keeps native Option text on macOS (libghostty's default
        // option-as-alt=false); other platforms prefix an unconsumed Alt.
        const ALT_B: &[u8] = if cfg!(target_os = "macos") { b"b" } else { b"\x1bb" };
        const KITTY_ALT_B: &[u8] = if cfg!(target_os = "macos") { b"b" } else { b"\x1b[98;3u" };
        const KEYS: &[(&str, Option<&str>, &[u8], &[u8], &[u8])] = &[
            // key, typed, plain, kitty disambiguate (>1u, Neovim), kitty report-all (>9u)
            ("a", Some("a"), b"a", b"a", b"\x1b[97u"),
            ("shift-a", Some("A"), b"A", b"A", b"\x1b[97;2u"),
            ("shift-;", Some(":"), b":", b":", b"\x1b[59;2u"),
            ("shift-:", Some(":"), b":", b":", b"\x1b[59;2u"),
            ("shift-1", Some("!"), b"!", b"!", b"\x1b[49;2u"),
            ("space", Some(" "), b" ", b" ", b"\x1b[32u"),
            ("ctrl-c", None, b"\x03", b"\x1b[99;5u", b"\x1b[99;5u"),
            ("ctrl-[", None, b"\x1b", b"\x1b[91;5u", b"\x1b[91;5u"),
            // GPUI strips Shift from punctuation; control text is absent.
            ("ctrl-_", None, b"\x1f", b"\x1b[45;6u", b"\x1b[45;6u"),
            ("ctrl--", None, b"\x1f", b"\x1b[45;5u", b"\x1b[45;5u"),
            // Also accept backends that retain the physical minus and Shift.
            ("ctrl-shift--", None, b"\x1f", b"\x1b[45;6u", b"\x1b[45;6u"),
            ("ctrl-/", None, b"\x1f", b"\x1b[47;5u", b"\x1b[47;5u"),
            ("ctrl-i", None, b"\t", b"\x1b[105;5u", b"\x1b[105;5u"),
            ("ctrl-m", None, b"\r", b"\x1b[109;5u", b"\x1b[109;5u"),
            ("ctrl-]", None, b"\x1d", b"\x1b[93;5u", b"\x1b[93;5u"),
            ("ctrl-\\", None, b"\x1c", b"\x1b[92;5u", b"\x1b[92;5u"),
            ("ctrl-space", None, b"\x00", b"\x1b[32;5u", b"\x1b[32;5u"),
            ("alt-b", Some("b"), ALT_B, KITTY_ALT_B, b"\x1b[98;3u"),
            ("alt-b", Some("∫"), "∫".as_bytes(), "∫".as_bytes(), b"\x1b[98;3u"),
            ("alt-s", Some("\u{df}"), "\u{df}".as_bytes(), "\u{df}".as_bytes(), b"\x1b[115;3u"),
            ("escape", None, b"\x1b", b"\x1b[27u", b"\x1b[27u"),
            ("enter", None, b"\r", b"\r", b"\x1b[13u"),
            ("shift-enter", None, b"\x1b[27;2;13~", b"\x1b[13;2u", b"\x1b[13;2u"),
            ("tab", None, b"\t", b"\t", b"\x1b[9u"),
            ("shift-tab", None, b"\x1b[Z", b"\x1b[9;2u", b"\x1b[9;2u"),
            ("backspace", None, b"\x7f", b"\x7f", b"\x1b[127u"),
            ("up", None, b"\x1b[A", b"\x1b[A", b"\x1b[A"),
            ("ctrl-left", None, b"\x1b[1;5D", b"\x1b[1;5D", b"\x1b[1;5D"),
            ("f1", None, b"\x1bOP", b"\x1b[P", b"\x1b[P"),
            ("f5", None, b"\x1b[15~", b"\x1b[15~", b"\x1b[15~"),
        ];
        let modes: [(&str, &[u8]); 3] = [("plain", b""), ("kitty >1u", b"\x1b[>1u"), ("kitty >9u", b"\x1b[>9u")];
        let mut wrong = Vec::new();
        for (m, (name, setup)) in modes.iter().enumerate() {
            for (spec, typed, plain, dis, all) in KEYS {
                let mut vt = Vt::new(20, 3);
                vt.write(setup);
                let want: &[u8] = [*plain, *dis, *all][m];
                let got = key_bytes(&mut vt, &press(spec, *typed)).unwrap_or_default();
                if got != want {
                    wrong.push(format!("{name:10} {spec:12} sent {:?}, Ghostty sends {:?}", String::from_utf8_lossy(&got), String::from_utf8_lossy(want)));
                }
            }
        }
        assert!(wrong.is_empty(), "\n{}", wrong.join("\n"));
    }

    #[test]
    fn minus_control_aliases_respect_modify_other_keys() {
        for (spec, typed, modified) in [
            ("ctrl--", None, b"\x1b[27;5;45~".as_slice()),
            ("ctrl--", Some("-"), b"\x1b[27;5;45~"),
            ("ctrl-_", None, b"\x1b[27;6;95~"),
            ("ctrl-_", Some("_"), b"\x1b[27;6;95~"),
            ("ctrl-shift--", None, b"\x1b[27;6;95~"),
            ("ctrl-shift--", Some("_"), b"\x1b[27;6;95~"),
        ] {
            for (setup, expected) in [
                (b"".as_slice(), b"\x1f".as_slice()),
                (b"\x1b[>4;1m", b"\x1f"),
                (b"\x1b[>4;2m", modified),
                (b"\x1b[>4;2m\x1b[>4;0m", b"\x1f"),
            ] {
                let mut vt = Vt::new(20, 3);
                vt.write(setup);
                assert_eq!(key_bytes(&mut vt, &press(spec, typed)).as_deref(), Some(expected), "{spec}, typed={typed:?}, setup={setup:?}");
            }
        }
    }

    #[test]
    fn control_aliases_respect_modify_other_keys() {
        for (setup, expected) in [
            (b"".as_slice(), [b"\x1b".as_slice(), b"\t", b"\r"]),
            (b"\x1b[>4;2m".as_slice(), [b"\x1b[27;5;91~".as_slice(), b"\x1b[27;5;105~", b"\x1b[27;5;109~"]),
            (b"\x1b[>4;2m\x1b[>4;0m".as_slice(), [b"\x1b".as_slice(), b"\t", b"\r"]),
            (b"\x1b[>4;1m".as_slice(), [b"\x1b".as_slice(), b"\t", b"\r"]),
            (b"\x1b[>1u".as_slice(), [b"\x1b[91;5u".as_slice(), b"\x1b[105;5u", b"\x1b[109;5u"]),
            (b"\x1b[>4;2m\x1b[>1u".as_slice(), [b"\x1b[91;5u".as_slice(), b"\x1b[105;5u", b"\x1b[109;5u"]),
        ] {
            let mut vt = Vt::new(20, 3);
            vt.write(setup);
            for (spec, want) in ["ctrl-[", "ctrl-i", "ctrl-m"].into_iter().zip(expected) {
                assert_eq!(key_bytes(&mut vt, &press(spec, None)).as_deref(), Some(want), "{spec}, setup={setup:?}");
            }
        }
    }

    /// Without Kitty, Windows' ConPTY drops Shift+Enter as Ghostty sends it;
    /// a win32-input-mode request (even split across reads) sends modified
    /// Enter as a native key event instead.
    #[test]
    fn enter_with_a_modifier_goes_as_a_windows_key_event_when_the_program_asks() {
        let mut vt = Vt::new(20, 3);
        let send = |vt: &mut Vt, spec| String::from_utf8(key_bytes(vt, &press(spec, None)).unwrap()).unwrap();
        assert_eq!(send(&mut vt, "shift-enter"), "\x1b[27;2;13~");
        vt.write(b"\x1b[?90");
        vt.write(b"01h");
        assert_eq!(send(&mut vt, "shift-enter"), "\x1b[13;28;13;1;16;1_\x1b[13;28;13;0;16;1_");
        assert_eq!(send(&mut vt, "ctrl-enter"), "\x1b[13;28;10;1;8;1_\x1b[13;28;10;0;8;1_");
        assert_eq!(send(&mut vt, "enter"), "\r");
        vt.write(b"\x1b[?9001l");
        assert_eq!(send(&mut vt, "shift-enter"), "\x1b[27;2;13~");
    }

    #[test]
    fn escape_keeps_the_next_key_separate_in_each_keyboard_mode() {
        for flags in [0, 1, 9] {
            for win32 in [false, true] {
                let mut vt = Vt::new(20, 3);
                if win32 { vt.write(b"\x1b[?9001h"); }
                vt.write(format!("\x1b[>{flags}u").as_bytes());
                let escape: &[u8] = if flags != 0 {
                    b"\x1b[27u".as_slice()
                } else if win32 {
                    b"\x1b[27;1;27;1;0;1_\x1b[27;1;27;0;0;1_"
                } else {
                    b"\x1b"
                };
                for (next, text, expected) in [
                    ("ctrl-c", None, if flags == 0 { b"\x03".as_slice() } else { b"\x1b[99;5u" }),
                    ("ctrl-c", Some("c"), if flags == 0 { b"\x03".as_slice() } else { b"\x1b[99;5u" }),
                    ("a", Some("a"), if flags & 8 == 0 { b"a".as_slice() } else { b"\x1b[97u" }),
                    ("space", Some(" "), if flags & 8 == 0 { b" ".as_slice() } else { b"\x1b[32u" }),
                    ("escape", None, escape),
                ] {
                    assert_eq!(key_bytes(&mut vt, &press("escape", None)).as_deref(), Some(escape), "flags={flags}, win32={win32}");
                    assert_eq!(key_bytes(&mut vt, &press(next, text)).as_deref(), Some(expected), "flags={flags}, win32={win32}, {next}");
                }
                vt.write(b"\x1b[<u");
                let restored = if win32 { b"\x1b[27;1;27;1;0;1_\x1b[27;1;27;0;0;1_".as_slice() } else { b"\x1b" };
                assert_eq!(key_bytes(&mut vt, &press("escape", None)).as_deref(), Some(restored));
                vt.write(b"\x1b[?9001l");
                assert_eq!(key_bytes(&mut vt, &press("escape", None)).unwrap(), b"\x1b");
            }
        }
        let mut vt = Vt::new(20, 3);
        vt.write(b"\x1b[?9001h");
        for (spec, held) in [("shift-escape", 16), ("ctrl-escape", 8), ("alt-escape", 2)] {
            let expected = format!("\x1b[27;1;27;1;{held};1_\x1b[27;1;27;0;{held};1_");
            assert_eq!(key_bytes(&mut vt, &press(spec, None)).unwrap(), expected.as_bytes());
        }
    }

    #[test]
    fn kitty_input_takes_precedence_over_win32() {
        for flags in 1..=31 {
            for win32_first in [false, true] {
                let mut vt = Vt::new(20, 3);
                if win32_first { vt.write(b"\x1b[?9001h"); }
                vt.write(format!("\x1b[>{flags}u").as_bytes());
                if !win32_first { vt.write(b"\x1b[?9001h"); }
                for (spec, expected) in [
                    ("escape", b"\x1b[27u".as_slice()),
                    ("shift-enter", b"\x1b[13;2u".as_slice()),
                    ("ctrl-enter", b"\x1b[13;5u"),
                    ("alt-enter", b"\x1b[13;3u"),
                ] {
                    assert_eq!(key_bytes(&mut vt, &press(spec, None)).as_deref(), Some(expected), "flags={flags}, win32_first={win32_first}, {spec}");
                }
            }
        }
    }

    #[test]
    fn kitty_input_tracks_terminal_mode_changes() {
        let mut vt = Vt::new(20, 3);
        vt.write(b"\x1b[?9001h");
        let win32 = b"\x1b[13;28;13;1;16;1_\x1b[13;28;13;0;16;1_".as_slice();
        let kitty = b"\x1b[13;2u".as_slice();
        for (output, expected) in [
            (b"\x1b[>5u".as_slice(), kitty),
            (b"\x1b[>0u", win32),
            (b"\x1b[<u", kitty),
            (b"\x1b[<u", win32),
            (b"\x1b[=0;1u\x1b[=5;1u\x1b[?9001h", kitty),
            (b"\x1b[?1049h", win32),
            (b"\x1b[?1049l", kitty),
            (b"\x1b[=0;1u", win32),
        ] {
            vt.write(output);
            assert_eq!(key_bytes(&mut vt, &press("shift-enter", None)).as_deref(), Some(expected), "output={output:?}");
        }
    }

    #[test]
    fn programs_are_told_the_cell_in_device_pixels() {
        let cell = gpui::size(gpui::px(8.4), gpui::px(21.5));
        assert_eq!(super::device_cell(cell, 1.0), (8, 22));
        assert_eq!(super::device_cell(cell, 2.0), (17, 43));
        assert_eq!(super::device_cell(gpui::size(gpui::px(0.0), gpui::px(0.0)), 2.0), (1, 1));
        assert_eq!(super::display_update(&mut None, &crate::vt::theme(), (17, 43)).unwrap()["cell"], serde_json::json!([17, 43]));
    }

    #[test]
    fn theme_changes_update_core_facts_without_resizing() {
        use crate::vt::{theme, Rgb};
        let mut theme = theme();
        let cell = (9, 18);
        let mut told = None;
        let first = super::display_update(&mut told, &theme, cell).unwrap();
        assert_eq!(first["cell"], serde_json::json!([9, 18]));
        assert!(super::display_update(&mut told, &theme, cell).is_none());

        for background in [Rgb(255, 255, 255), Rgb(23, 25, 29)] {
            theme.bg = background;
            let update = super::display_update(&mut told, &theme, cell)
                .expect("a theme-only change must reach the core");
            assert_eq!(update["bg"], format!("#{:02x}{:02x}{:02x}", background.0, background.1, background.2));
            assert_eq!(update["cell"], first["cell"]);
            assert!(super::display_update(&mut told, &theme, cell).is_none());
        }

        theme.fg = Rgb(1, 2, 3);
        assert_eq!(super::display_update(&mut told, &theme, cell).unwrap()["fg"], "#010203");
        theme.cursor = Rgb(4, 5, 6);
        assert_eq!(super::display_update(&mut told, &theme, cell).unwrap()["cursor"], "#040506");
        assert_eq!(super::display_update(&mut told, &theme, (17, 43)).unwrap()["cell"], serde_json::json!([17, 43]));
        theme.selection_bg = Rgb(7, 8, 9);
        assert!(super::display_update(&mut told, &theme, (17, 43)).is_none(), "local selection colors are not core display facts");
    }

    #[test]
    fn scroll_takes_exactly_one_of_lines_pages_or_to() {
        assert_eq!(scroll_target(&json!({ "lines": -5 })), Ok(ScrollTarget::Lines(-5)));
        assert_eq!(scroll_target(&json!({ "pages": -0.5 })), Ok(ScrollTarget::Pages(-0.5)));
        assert_eq!(scroll_target(&json!({ "to": "top" })), Ok(ScrollTarget::Top));
        assert_eq!(scroll_target(&json!({ "to": "bottom", "terminal": "t1" })), Ok(ScrollTarget::Bottom));
        assert_eq!(scroll_target(&json!({ "lines": null, "to": "top" })), Ok(ScrollTarget::Top), "null is omitted");
    }

    #[test]
    fn scroll_names_missing_and_repeated_targets() {
        let needs_one = "terminal.scroll needs one of lines, pages, to";
        assert_eq!(scroll_target(&json!({})), Err(needs_one.into()));
        assert_eq!(scroll_target(&json!({ "terminal": "t1", "lines": null })), Err(needs_one.into()));
        assert_eq!(scroll_target(&json!({ "lines": 1, "to": "top" })), Err("terminal.scroll takes one of lines, pages, to, not lines and to".into()));
        assert_eq!(scroll_target(&json!({ "lines": 1, "pages": 1, "to": "top" })), Err("terminal.scroll takes one of lines, pages, to, not lines and pages and to".into()));
    }

    #[test]
    fn scroll_rejects_values_the_target_does_not_take() {
        let error = |args: Value| scroll_target(&args).unwrap_err();
        assert_eq!(error(json!({ "lines": 1.5 })), "terminal.scroll lines is not a whole number: 1.5");
        assert_eq!(error(json!({ "lines": "5" })), "terminal.scroll lines is not a whole number: \"5\"");
        assert_eq!(error(json!({ "pages": "half" })), "terminal.scroll pages is not a finite number: \"half\"");
        assert_eq!(error(json!({ "to": "middle" })), "terminal.scroll to is \"top\" or \"bottom\", not \"middle\"");
        assert_eq!(error(json!({ "to": 5 })), "terminal.scroll to is \"top\" or \"bottom\", not 5");
    }

    #[test]
    fn pages_become_whole_lines_of_the_terminals_rows() {
        assert_eq!(pages_to_lines(1.0, 24), 24);
        assert_eq!(pages_to_lines(-1.0, 24), -24);
        assert_eq!(pages_to_lines(-0.5, 24), -12);
        assert_eq!(pages_to_lines(-0.5, 25), -13, "half of an odd row count rounds away from zero");
        assert_eq!(pages_to_lines(0.02, 24), 0);
    }

    #[gpui::test]
    fn flush_output_clock_notifies_pending_terminals_before_the_33ms_timer(cx: &mut gpui::TestAppContext) {
        use gpui::*;
        use std::cell::Cell;
        use std::rc::Rc;
        use std::time::Duration;

        let terminal = cx.new(|cx| super::TerminalView::attach(crate::hc::offline(), "t1".into(), (40, 5), cx));
        let notifies = Rc::new(Cell::new(0usize));
        let _sub = cx.update(|cx| {
            cx.observe(&terminal, {
                let notifies = notifies.clone();
                move |_, _| {
                    notifies.set(notifies.get() + 1);
                }
            })
        });
        cx.run_until_parked();
        notifies.set(0);

        terminal.update(cx, |terminal, cx| {
            terminal.mark_shown();
            assert!(terminal.ingest([crate::hc::Stream::Data(b"hello output\r\n".to_vec())], cx));
        });
        assert_eq!(notifies.get(), 0, "output clock batches notifications until 33ms elapses");

        cx.update(super::flush_output_clock);
        cx.run_until_parked();
        assert_eq!(notifies.get(), 1, "flushing output clock must notify immediately before 33ms");

        cx.executor().advance_clock(Duration::from_millis(33));
        cx.run_until_parked();
        assert_eq!(notifies.get(), 1, "subsequent 33ms tick must not emit a duplicate notification");
    }

    fn bidi_cell(text: &str) -> crate::vt::Cell {
        crate::vt::Cell { text: text.into(), ..Default::default() }
    }

    fn bidi_texts(cells: &[crate::vt::Cell]) -> Vec<String> {
        cells.iter().map(|c| c.text.clone()).collect()
    }

    #[test]
    fn bidi_row_reverses_pure_hebrew() {
        let row: Vec<_> = "שלום".chars().map(|c| bidi_cell(&c.to_string())).collect();
        let super::BidiRow { cells: out, map, .. } = super::bidi_row(&row).expect("a Hebrew row moves");
        assert_eq!(map, vec![3, 2, 1, 0]);
        assert_eq!(bidi_texts(&out), vec!["ם", "ו", "ל", "ש"]);
    }

    #[test]
    fn bidi_row_keeps_latin_and_digits_left_to_right_around_hebrew() {
        let row: Vec<_> = "abc שלום 12".chars().map(|c| bidi_cell(&c.to_string())).collect();
        let super::BidiRow { cells: out, map, .. } = super::bidi_row(&row).expect("mixed row moves its Hebrew run");
        // The space and the digits after Hebrew resolve to the right-to-left run (UAX#9 N1),
        // so "שלום 12" displays as "12 םולש".
        assert_eq!(map, vec![0, 1, 2, 3, 9, 10, 8, 7, 6, 5, 4]);
        assert_eq!(bidi_texts(&out), vec!["a", "b", "c", " ", "1", "2", " ", "ם", "ו", "ל", "ש"]);
    }

    #[test]
    fn bidi_row_never_moves_box_drawing_cells() {
        let row: Vec<_> = "שלום│ab".chars().map(|c| bidi_cell(&c.to_string())).collect();
        let super::BidiRow { cells: out, map, .. } = super::bidi_row(&row).expect("the Hebrew paragraph moves");
        assert_eq!(map, vec![3, 2, 1, 0, 4, 5, 6], "the box cell keeps its column and the Latin paragraph stays");
        assert_eq!(bidi_texts(&out), vec!["ם", "ו", "ל", "ש", "│", "a", "b"]);
    }

    #[test]
    fn bidi_row_mirrors_brackets_between_right_to_left_letters() {
        let row: Vec<_> = "א(ב)ג".chars().map(|c| bidi_cell(&c.to_string())).collect();
        let super::BidiRow { cells: out, map, .. } = super::bidi_row(&row).expect("a Hebrew row moves");
        assert_eq!(map, vec![4, 3, 2, 1, 0]);
        assert_eq!(bidi_texts(&out), vec!["ג", "(", "ב", ")", "א"], "brackets in a right-to-left run are mirrored");
    }

    #[test]
    fn bidi_row_moves_a_wide_cell_with_its_tail() {
        let mut wide = bidi_cell("（");
        wide.wide = true;
        let row = vec![bidi_cell("א"), wide, bidi_cell(""), bidi_cell("ב")];
        let super::BidiRow { cells: out, map, .. } = super::bidi_row(&row).expect("the right-to-left run moves");
        assert_eq!(map, vec![3, 1, 2, 0], "the wide head and its empty tail move together");
        assert_eq!(bidi_texts(&out), vec!["ב", "（", "", "א"]);
        assert!(out[1].wide, "the head keeps its wide flag");
    }

    #[test]
    fn bidi_row_returns_none_for_ascii_rows() {
        let row: Vec<_> = "abc 123".chars().map(|c| bidi_cell(&c.to_string())).collect();
        assert!(super::bidi_row(&row).is_none());
    }

    fn bidi_cells(text: &str) -> Vec<crate::vt::Cell> {
        text.chars().map(|c| bidi_cell(&c.to_string())).collect()
    }

    #[test]
    fn bidi_shift_x_maps_the_pointer_to_the_logical_cell() {
        // "אבגד" shows as "דגבא": visual column 0 holds logical column 3.
        let row = bidi_cells("אבגד");
        assert_eq!(super::bidi_shift_x(&row, 5.0, 10.0, false), 35.0);
        assert_eq!(super::bidi_shift_x(&row, 35.0, 10.0, false), 5.0);
        // The place inside the cell is kept, up to its last pixel (no clamping needed).
        assert_eq!(super::bidi_shift_x(&row, 9.75, 10.0, false), 39.75);
        assert_eq!(super::bidi_shift_x(&row, 39.75, 10.0, false), 9.75);
    }

    #[test]
    fn bidi_drag_includes_both_rtl_endpoints() {
        let mut vt = crate::vt::Vt::new(30, 1);
        vt.write("SEL: אבגדה וזחטי כלמנס".as_bytes());
        let row = vt.viewport_row(0).unwrap();
        for (step, x) in [(super::Select::Press, 208.0), (super::Select::Drag, 182.0)] {
            let x = super::bidi_shift_x(&row, x, 10.0, true);
            vt.select(step, (x / 10.0) as u16, 0, x, 5.0, 10.0, 10.0);
        }
        assert_eq!(vt.selection_text().as_deref(), Some("בגד"));

        // An RTL cell can keep its column and still have reversed edges.
        let row = bidi_cells("a א b");
        assert_eq!(super::bidi_shift_x(&row, 22.0, 10.0, true), 28.0);
        assert_eq!(super::bidi_shift_x(&row, 30.0, 10.0, true), 30.0);
        assert!(super::bidi_shift_x(&row, 20.0, 10.0, true) < 30.0);
    }

    #[test]
    fn bidi_shift_x_keeps_fractional_width_rtl_edges_in_the_logical_cell() {
        let row = bidi_cells("אבגדהוזחטי");
        let cell_w = 8.4_f32;
        // Visual column 5 holds logical column 4 at this exact pixel boundary.
        let x = super::bidi_shift_x(&row, 42.0, cell_w, true);
        assert_eq!((x / cell_w) as usize, 4);
    }

    #[test]
    fn bidi_shift_x_leaves_other_pointers_alone() {
        assert_eq!(super::bidi_shift_x(&bidi_cells("abcd"), 5.0, 10.0, false), 5.0);
        // Past the last cell of a Hebrew row (padding) nothing maps.
        assert_eq!(super::bidi_shift_x(&bidi_cells("אבגד"), 45.0, 10.0, false), 45.0);
        assert_eq!(super::bidi_shift_x(&bidi_cells("אבגד"), -1.0, 10.0, false), -1.0);
    }

    /// Lays out `input` (one cell per char) and returns the visual text, after
    /// checking the map is a permutation of the columns.
    fn bidi_visual(input: &str) -> String {
        let row = bidi_cells(input);
        match super::bidi_row(&row) {
            Some(super::BidiRow { cells: out, map, .. }) => {
                let mut sorted = map.clone();
                sorted.sort_unstable();
                assert!(sorted.iter().enumerate().all(|(i, &v)| i == v), "{input}: map is a permutation");
                bidi_texts(&out).concat()
            }
            None => input.to_string(),
        }
    }

    #[test]
    fn bidi_row_numbers_and_mixed_runs_follow_uax9() {
        assert_eq!(bidi_visual("abc אבג 123"), "abc 123 גבא");
        assert_eq!(bidi_visual("abc שלום 123 עולם xyz"), "abc םלוע 123 םולש xyz");
        assert_eq!(bidi_visual("קובץ config.toml לא נמצא"), "ץבוק config.toml אצמנ אל");
        assert_eq!(bidi_visual("אב 12"), "12 בא");
        assert_eq!(bidi_visual("שלום     "), "םולש     ");
        assert_eq!(bidi_visual("א 12 ב"), "ב 12 א");
        assert_eq!(bidi_visual("س ١٢"), "١٢ س");
    }

    #[test]
    fn bidi_row_keeps_combining_marks_on_their_base_cell() {
        let row: Vec<_> = ["a", " ", "שָׁ", "לוֹ", "ם"].iter().map(|t| bidi_cell(t)).collect();
        let super::BidiRow { cells: out, .. } = super::bidi_row(&row).expect("hebrew moves");
        assert_eq!(bidi_texts(&out), vec!["a", " ", "ם", "לוֹ", "שָׁ"]);
        let row: Vec<_> = ["x", " ", "بِ", "سْ", "م"].iter().map(|t| bidi_cell(t)).collect();
        let super::BidiRow { cells: out, .. } = super::bidi_row(&row).expect("arabic moves");
        assert_eq!(bidi_texts(&out), vec!["x", " ", "م", "سْ", "بِ"]);
    }

    #[test]
    fn bidi_row_wide_graphemes_keep_head_then_tail() {
        let mut emoji = bidi_cell("😀");
        emoji.wide = true;
        let row = vec![bidi_cell("א"), emoji, bidi_cell(""), bidi_cell("ב")];
        let super::BidiRow { cells: out, map, .. } = super::bidi_row(&row).expect("reordered");
        assert_eq!(bidi_texts(&out), vec!["ב", "😀", "", "א"]);
        assert_eq!(map, vec![3, 1, 2, 0]);

        let mut cjk = bidi_cell("中");
        cjk.wide = true;
        let row = vec![cjk, bidi_cell(""), bidi_cell(" "), bidi_cell("א"), bidi_cell("ב")];
        let super::BidiRow { cells: out, .. } = super::bidi_row(&row).expect("reordered");
        assert_eq!(bidi_texts(&out), vec!["中", "", " ", "ב", "א"]);
    }

    #[test]
    fn bidi_row_mirrors_more_brackets_and_splits_at_box_frames() {
        assert_eq!(bidi_visual("(שלום)"), "(םולש)");
        assert_eq!(bidi_visual("א (ב) ג"), "ג (ב) א");
        assert_eq!(bidi_visual("א «ב» ג"), "ג «ב» א");
        assert_eq!(bidi_visual("│ שלום │ עולם │"), "│ םולש │ םלוע │");
        assert_eq!(bidi_visual("─אב─גד─"), "─בא─דג─");
    }

    #[test]
    fn bidi_row_leaves_rows_without_rtl_text_untouched() {
        for input in ["abc 123 xyz", "中文 テスト", "┌──┐ │ab│ └──┘", "café ñ"] {
            assert!(super::bidi_row(&bidi_cells(input)).is_none(), "{input}");
        }
    }

    #[test]
    fn bidi_row_explicit_formatting_characters_follow_uax9() {
        assert_eq!(bidi_visual("x\u{202E}ab\u{202C}y"), "x\u{202E}\u{202C}bay");
        assert_eq!(bidi_visual("a \u{2067}אב\u{2069} c"), "a \u{2067}בא\u{2069} c");
        assert_eq!(bidi_visual("ab\u{200F}cd"), "ab\u{200F}cd");
    }

    #[test]
    fn bidi_row_keeps_a_leading_orphan_tail_cell() {
        let row = vec![bidi_cell(""), bidi_cell("א"), bidi_cell("ב")];
        let super::BidiRow { cells: out, .. } = super::bidi_row(&row).expect("reordered");
        assert_eq!(bidi_texts(&out), vec!["", "ב", "א"]);
    }

    #[test]
    fn bidi_shift_x_keeps_a_wide_cell_whole() {
        let mut wide = bidi_cell("（");
        wide.wide = true;
        let row = vec![bidi_cell("א"), wide, bidi_cell(""), bidi_cell("ב")];
        // Visual order is ב, wide head, wide tail, א: the tail stays right of its head.
        assert_eq!(super::bidi_shift_x(&row, 15.0, 10.0, false), 15.0, "the wide head");
        assert_eq!(super::bidi_shift_x(&row, 25.0, 10.0, false), 25.0, "the wide tail");
        assert_eq!(super::bidi_shift_x(&row, 5.0, 10.0, false), 35.0);
        assert_eq!(super::bidi_shift_x(&row, 35.0, 10.0, false), 5.0);
    }

    #[test]
    fn bidi_visual_runs_follow_a_logical_range() {
        let row = bidi_cells("abc שלום 12");
        let super::BidiRow { map, .. } = super::bidi_row(&row).unwrap();
        // Logical 4..=7 ("שלום") shows reversed in one run; logical 3..=5 splits around it.
        assert_eq!(super::bidi_visual_runs(&map, 4, 7), vec![(7, 10)]);
        assert_eq!(super::bidi_visual_runs(&map, 3, 5), vec![(3, 3), (9, 10)]);
    }

    #[test]
    fn bidi_shaping_order_puts_arabic_letters_in_reading_order() {
        let row = bidi_cells("سلام");
        let super::BidiRow { cells: visual, map, .. } = super::bidi_row(&row).unwrap();
        // The cells show reversed; the shaper still gets the word as typed, so letters join.
        let order = super::bidi_shaping_order(&visual, 0..4, Some(&map));
        assert_eq!(order, vec![3, 2, 1, 0]);
        let shaped: String = order.iter().map(|&i| visual[i].text.as_str()).collect();
        assert_eq!(shaped, "سلام");
    }

    #[test]
    fn bidi_shaping_order_stops_at_neutral_and_left_to_right_cells() {
        let row = bidi_cells("سلام (دنیا) ab");
        let super::BidiRow { cells: visual, map, .. } = super::bidi_row(&row).unwrap();
        let order = super::bidi_shaping_order(&visual, 0..visual.len(), Some(&map));
        let shaped: String = order.iter().map(|&i| visual[i].text.as_str()).collect();
        // The brackets keep the visual order (and their mirrored form); only letter stretches turn.
        assert!(shaped.contains("سلام"), "{shaped}");
        assert!(shaped.contains("دنیا"), "{shaped}");
        assert_eq!(order.len(), visual.len());
        let mut sorted = order.clone();
        sorted.sort_unstable();
        assert_eq!(sorted, (0..visual.len()).collect::<Vec<_>>(), "every cell goes to the shaper once");
        assert_eq!(super::bidi_shaping_order(&visual, 2..4, None), vec![2, 3]);
    }

    #[test]
    fn bidi_viewport_row_reads_cells_for_the_pointer_map() {
        let mut vt = crate::vt::Vt::new(10, 2);
        vt.write("\r\nאבגד".as_bytes());
        let row = vt.viewport_row(1).expect("row 1 exists");
        assert_eq!(row.len(), 10);
        assert_eq!(bidi_texts(&row[..4]), vec!["א", "ב", "ג", "ד"]);
        assert_eq!(super::bidi_shift_x(&row, 5.0, 10.0, false), 35.0, "column 0 of the bottom row is logical column 3");
        assert_eq!(super::bidi_shift_x(&vt.viewport_row(0).unwrap(), 5.0, 10.0, false), 5.0, "a blank row is unchanged");
        assert!(vt.viewport_row(2).is_none());
    }
