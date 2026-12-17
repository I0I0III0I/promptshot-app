//! Bounded synthetic Rust test child. NEVER launches the product.
use std::{
    io,
    os::windows::ffi::OsStrExt,
    path::Path,
    ptr::{null, null_mut},
    time::Instant,
};
use windows_sys::Win32::{
    Foundation::*,
    System::{JobObjects::*, Threading::*},
};
struct Handle(HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}
fn ok(v: i32) -> io::Result<()> {
    if v == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}
fn wide(s: &std::ffi::OsStr) -> Vec<u16> {
    s.encode_wide().chain(Some(0)).collect()
}
pub fn run(run: &Path, generation: &str) -> io::Result<serde_json::Value> {
    crate::handoff::confined(run, &crate::handoff::source().join("app/tests/out"))?;
    if !matches!(generation, "S" | "A" | "B") {
        return Err(io::Error::other("generation"));
    }
    let exe = std::env::current_exe()?;
    let command = format!(
        "\"{}\" --exact tests::owned_child --ignored --nocapture",
        exe.display()
    );
    // Test-only child accepts only a fresh run token, deriving Store under source anchor.
    // Environment is local to CreateProcessW's explicit block, not global mutation.
    let mut vars: std::collections::BTreeMap<std::ffi::OsString, std::ffi::OsString> =
        std::env::vars_os().collect();
    vars.insert(
        "PSHOT_HANDOFF_RUN_TOKEN".into(),
        run.file_name().unwrap().to_owned(),
    );
    vars.insert("PSHOT_HANDOFF_GENERATION".into(), generation.into());
    let mut environment: Vec<u16> = vec![];
    for (k, v) in vars {
        environment.extend(k.encode_wide());
        environment.push('=' as u16);
        environment.extend(v.encode_wide());
        environment.push(0);
    }
    environment.push(0);
    let start = Instant::now();
    unsafe {
        let job = Handle(CreateJobObjectW(null(), null()));
        if job.0.is_null() {
            return Err(io::Error::last_os_error());
        }
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        ok(SetInformationJobObject(
            job.0,
            JobObjectExtendedLimitInformation,
            &limits as *const _ as _,
            std::mem::size_of_val(&limits) as u32,
        ))?;
        let mut si: STARTUPINFOW = std::mem::zeroed();
        si.cb = std::mem::size_of_val(&si) as u32;
        let mut pi: PROCESS_INFORMATION = std::mem::zeroed();
        let mut cmd = wide(std::ffi::OsStr::new(&command));
        ok(CreateProcessW(
            wide(exe.as_os_str()).as_ptr(),
            cmd.as_mut_ptr(),
            null(),
            null(),
            0,
            CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT | CREATE_NO_WINDOW,
            environment.as_ptr() as _,
            null(),
            &si,
            &mut pi,
        ))?;
        let process = Handle(pi.hProcess);
        let thread = Handle(pi.hThread);
        if let Err(e) = ok(AssignProcessToJobObject(job.0, process.0)) {
            TerminateProcess(process.0, 1);
            WaitForSingleObject(process.0, 5000);
            return Err(e);
        }
        let mut creation: FILETIME = std::mem::zeroed();
        let mut exit = creation;
        let mut kernel = creation;
        let mut user = creation;
        ok(GetProcessTimes(
            process.0,
            &mut creation,
            &mut exit,
            &mut kernel,
            &mut user,
        ))?;
        let mut image = vec![0u16; 32768];
        let mut length = image.len() as u32;
        ok(QueryFullProcessImageNameW(
            process.0,
            0,
            image.as_mut_ptr(),
            &mut length,
        ))?;
        let actual = String::from_utf16(&image[..length as usize]).map_err(io::Error::other)?;
        if !actual.eq_ignore_ascii_case(&exe.to_string_lossy()) {
            return Err(io::Error::other("image mismatch"));
        }
        if ResumeThread(thread.0) == u32::MAX {
            return Err(io::Error::last_os_error());
        }
        let resumed_ns = start.elapsed().as_nanos();
        if WaitForSingleObject(process.0, 15000) != WAIT_OBJECT_0 {
            return Err(io::Error::other("owned child timeout/wait"));
        }
        let waited_ns = start.elapsed().as_nanos();
        let mut code = 0;
        ok(GetExitCodeProcess(process.0, &mut code))?;
        let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = std::mem::zeroed();
        ok(QueryInformationJobObject(
            job.0,
            JobObjectBasicAccountingInformation,
            &mut info as *mut _ as _,
            std::mem::size_of_val(&info) as u32,
            null_mut(),
        ))?;
        // Process signaling may precede Job accounting removal. Bounded drain;
        // never turn an initial nonempty result into assumed success.
        let drain = Instant::now();
        while code == 0 && info.ActiveProcesses != 0 && drain.elapsed().as_millis() < 1000 {
            std::thread::sleep(std::time::Duration::from_millis(10));
            ok(QueryInformationJobObject(
                job.0,
                JobObjectBasicAccountingInformation,
                &mut info as *mut _ as _,
                std::mem::size_of_val(&info) as u32,
                null_mut(),
            ))?;
        }
        if code != 0 || info.ActiveProcesses != 0 {
            return Err(io::Error::other(format!(
                "child exit={code}, Job active={}",
                info.ActiveProcesses
            )));
        }
        Ok(
            serde_json::json!({"pid":pi.dwProcessId,"creation_filetime":((creation.dwHighDateTime as u64)<<32)|(creation.dwLowDateTime as u64),"image":actual,"image_sha256":crate::handoff::hash(&std::fs::read(&exe)?),"generation":generation,"original_handle_wait":true,"job_assigned_before_resume":true,"job_active":info.ActiveProcesses,"exit_code":code,"resumed_ns":resumed_ns.to_string(),"waited_ns":waited_ns.to_string(),"boundary":"SYNTH Rust Store child, not native application"}),
        )
    }
}
