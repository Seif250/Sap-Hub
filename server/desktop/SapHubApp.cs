using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace SapHubDesktop
{
    static class Program
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool SetDllDirectory(string lpPathName);

        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();

        [STAThread]
        static void Main()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            string wvLibDir = Path.Combine(baseDir, "server", "webview2");

            try { SetProcessDPIAware(); } catch { }
            try
            {
                if (Directory.Exists(wvLibDir))
                {
                    SetDllDirectory(wvLibDir);
                }
            }
            catch { }

            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args)
            {
                if (args.Name != null && args.Name.StartsWith("Microsoft.Web.WebView2.", StringComparison.OrdinalIgnoreCase))
                {
                    int commaIdx = args.Name.IndexOf(',');
                    string simpleName = commaIdx >= 0 ? args.Name.Substring(0, commaIdx) : args.Name;
                    string candidate = Path.Combine(wvLibDir, simpleName + ".dll");
                    if (File.Exists(candidate))
                    {
                        return Assembly.LoadFrom(candidate);
                    }
                }
                return null;
            };

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            StartGui(baseDir, wvLibDir);
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void StartGui(string baseDir, string wvLibDir)
        {
            try
            {
                if (Directory.Exists(wvLibDir))
                {
                    CoreWebView2Environment.SetLoaderDllFolderPath(wvLibDir);
                }
            }
            catch { }

            Application.Run(new MainForm(baseDir));
        }
    }

    public class MainForm : Form
    {
        private const int ServerPort = 8787;
        private const string HubUrl = "http://localhost:8787";
        private const string SyncUrl = "http://127.0.0.1:8787/api/sync-cookies";
        private const string SapUrl = "https://prd-sap.sms.britishcouncil.org/sap/bc/webdynpro/sap/z_her_wa_student?WDCONFIGURATIONID=Z_HER_AC_STUDENT";
        private const string SapRootUrl = "https://sms.britishcouncil.org";

        private readonly string baseDir;
        private readonly HttpClient httpClient;
        private readonly JavaScriptSerializer serializer;
        private readonly System.Windows.Forms.Timer syncTimer;

        private Panel topBar;
        private Panel contentPanel;
        private Button btnHub;
        private Button btnSap;
        private Label lblStatus;
        private Button btnSync;
        private Button btnReloadSap;
        private Button btnOpenBrowser;

        private WebView2 hubView;
        private WebView2 sapView;

        private bool hubReady = false;
        private bool sapReady = false;
        private bool isSyncing = false;
        private bool wasAuthenticated = false;
        private string lastSyncedCookie = "";

        public MainForm(string baseDir)
        {
            this.baseDir = baseDir;
            this.httpClient = new HttpClient();
            this.httpClient.Timeout = TimeSpan.FromSeconds(10);
            this.serializer = new JavaScriptSerializer();
            this.syncTimer = new System.Windows.Forms.Timer();
            this.syncTimer.Interval = 15000;
            this.syncTimer.Tick += async delegate { await SyncSapCookiesAsync(false); };

            EnsureLocalServerRunning();
            BuildLayout();

            this.Load += async delegate { await InitWebViewsAsync(); };
            this.FormClosing += delegate
            {
                try { syncTimer.Stop(); syncTimer.Dispose(); } catch { }
                try { httpClient.Dispose(); } catch { }
            };
        }

        private bool IsPortOpen(int port)
        {
            TcpClient client = null;
            try
            {
                client = new TcpClient();
                IAsyncResult ar = client.BeginConnect("127.0.0.1", port, null, null);
                bool ok = ar.AsyncWaitHandle.WaitOne(200);
                if (!ok) return false;
                client.EndConnect(ar);
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (client != null)
                {
                    try { client.Close(); } catch { }
                }
            }
        }

        private void EnsureLocalServerRunning()
        {
            if (IsPortOpen(ServerPort)) return;
            string serverExe = Path.Combine(baseDir, "sap-hub-server.exe");
            if (!File.Exists(serverExe)) return;

            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = serverExe;
                psi.Arguments = "--background --port " + ServerPort.ToString();
                psi.WorkingDirectory = baseDir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                Process.Start(psi);

                for (int i = 0; i < 15; i++)
                {
                    if (IsPortOpen(ServerPort)) break;
                    Thread.Sleep(100);
                }
            }
            catch { }
        }

        private void BuildLayout()
        {
            this.Text = "SAP Student Hub — Sales Assistant (Desktop Bridge)";
            this.Width = 1380;
            this.Height = 860;
            this.MinimumSize = new Size(960, 640);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.BackColor = Color.FromArgb(244, 247, 251);

            Color navy = Color.FromArgb(9, 43, 87);
            Color activeBlue = Color.FromArgb(23, 105, 224);
            Color mutedNavy = Color.FromArgb(20, 60, 112);

            topBar = new Panel();
            topBar.Dock = DockStyle.Top;
            topBar.Height = 46;
            topBar.BackColor = navy;

            btnHub = CreateTopButton("Sales Assistant", 12, 8, 145, 30, activeBlue, true);
            btnHub.Click += delegate { ShowTab(true); };

            btnSap = CreateTopButton("SAP Sign-In", 165, 8, 125, 30, mutedNavy, false);
            btnSap.Click += delegate { ShowTab(false); };

            lblStatus = new Label();
            lblStatus.Text = "Initializing embedded SAP Bridge...";
            lblStatus.ForeColor = Color.FromArgb(253, 230, 138);
            lblStatus.Font = new Font("Segoe UI", 9f, FontStyle.Regular);
            lblStatus.AutoSize = false;
            lblStatus.Location = new Point(304, 13);
            lblStatus.Size = new Size(460, 22);
            lblStatus.TextAlign = ContentAlignment.MiddleLeft;

            btnSync = CreateRightButton("Sync Now", topBar.ClientSize.Width - 332, 8, 92, 30, mutedNavy);
            btnSync.Click += async delegate { await SyncSapCookiesAsync(true); };

            btnReloadSap = CreateRightButton("Refresh SAP", topBar.ClientSize.Width - 232, 8, 100, 30, mutedNavy);
            btnReloadSap.Click += delegate
            {
                if (sapReady && sapView.CoreWebView2 != null)
                {
                    sapView.CoreWebView2.Reload();
                }
            };

            btnOpenBrowser = CreateRightButton("Open in Browser", topBar.ClientSize.Width - 124, 8, 112, 30, mutedNavy);
            btnOpenBrowser.Click += delegate
            {
                try { Process.Start(HubUrl); } catch { }
            };

            topBar.Controls.Add(btnHub);
            topBar.Controls.Add(btnSap);
            topBar.Controls.Add(lblStatus);
            topBar.Controls.Add(btnSync);
            topBar.Controls.Add(btnReloadSap);
            topBar.Controls.Add(btnOpenBrowser);

            contentPanel = new Panel();
            contentPanel.Dock = DockStyle.Fill;
            contentPanel.BackColor = Color.White;

            hubView = new WebView2();
            hubView.Dock = DockStyle.Fill;

            sapView = new WebView2();
            sapView.Dock = DockStyle.Fill;
            sapView.Visible = false;

            contentPanel.Controls.Add(sapView);
            contentPanel.Controls.Add(hubView);

            this.Controls.Add(contentPanel);
            this.Controls.Add(topBar);

            this.Resize += delegate { PositionRightButtons(); };
            PositionRightButtons();
        }

        private void PositionRightButtons()
        {
            if (topBar == null) return;
            int w = topBar.ClientSize.Width;
            btnOpenBrowser.Location = new Point(w - 124, 8);
            btnReloadSap.Location = new Point(w - 232, 8);
            btnSync.Location = new Point(w - 332, 8);
            int statusMaxW = Math.Max(120, btnSync.Left - lblStatus.Left - 10);
            lblStatus.Width = statusMaxW;
        }

        private Button CreateTopButton(string text, int x, int y, int width, int height, Color bg, bool isBold)
        {
            Button btn = new Button();
            btn.Text = text;
            btn.Location = new Point(x, y);
            btn.Size = new Size(width, height);
            btn.FlatStyle = FlatStyle.Flat;
            btn.FlatAppearance.BorderSize = 0;
            btn.BackColor = bg;
            btn.ForeColor = Color.White;
            btn.Font = new Font("Segoe UI", 9.5f, isBold ? FontStyle.Bold : FontStyle.Regular);
            btn.Cursor = Cursors.Hand;
            return btn;
        }

        private Button CreateRightButton(string text, int x, int y, int width, int height, Color bg)
        {
            Button btn = CreateTopButton(text, x, y, width, height, bg, false);
            btn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            btn.Font = new Font("Segoe UI", 8.75f, FontStyle.Regular);
            btn.FlatAppearance.BorderSize = 1;
            btn.FlatAppearance.BorderColor = Color.FromArgb(46, 89, 146);
            return btn;
        }

        private void ShowTab(bool showHub)
        {
            Color activeBlue = Color.FromArgb(23, 105, 224);
            Color mutedNavy = Color.FromArgb(20, 60, 112);

            if (showHub)
            {
                sapView.Visible = false;
                hubView.Visible = true;
                hubView.BringToFront();
                btnHub.BackColor = activeBlue;
                btnHub.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
                btnSap.BackColor = mutedNavy;
                btnSap.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            }
            else
            {
                hubView.Visible = false;
                sapView.Visible = true;
                sapView.BringToFront();
                btnSap.BackColor = activeBlue;
                btnSap.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
                btnHub.BackColor = mutedNavy;
                btnHub.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            }
        }

        private async Task InitWebViewsAsync()
        {
            try
            {
                string profileDir = Path.Combine(baseDir, "server", "runtime", "webview2_profile");
                Directory.CreateDirectory(profileDir);

                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, profileDir, null);

                await hubView.EnsureCoreWebView2Async(env);
                hubReady = true;
                hubView.Source = new Uri(HubUrl);

                await sapView.EnsureCoreWebView2Async(env);
                sapReady = true;
                sapView.CoreWebView2.NavigationCompleted += async delegate
                {
                    await SyncSapCookiesAsync(false);
                };
                sapView.Source = new Uri(SapUrl);

                syncTimer.Start();
            }
            catch (Exception ex)
            {
                lblStatus.Text = "WebView2 Error: " + ex.Message;
                lblStatus.ForeColor = Color.FromArgb(254, 202, 202);
                MessageBox.Show(
                    "Could not initialize Microsoft Edge WebView2:\n\n" + ex.Message,
                    "SAP Student Hub",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }

        private bool IsSkippedAnalyticsCookie(string name)
        {
            if (string.IsNullOrEmpty(name)) return true;
            if (name.StartsWith("_ga", StringComparison.OrdinalIgnoreCase)) return true;
            if (name.StartsWith("_gid", StringComparison.OrdinalIgnoreCase)) return true;
            if (name.StartsWith("_gcl_", StringComparison.OrdinalIgnoreCase)) return true;
            if (name.StartsWith("Optanon", StringComparison.OrdinalIgnoreCase)) return true;
            if (name.StartsWith("OneTrust", StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        private int DomainScore(CoreWebView2Cookie c)
        {
            string d = (c.Domain ?? "").TrimStart('.').ToLowerInvariant();
            if (d == "prd-sap.sms.britishcouncil.org") return 3;
            if (d.EndsWith("prd-sap.sms.britishcouncil.org")) return 2;
            if (d.EndsWith("sms.britishcouncil.org")) return 1;
            return 0;
        }

        private async Task SyncSapCookiesAsync(bool manualTrigger)
        {
            if (!sapReady || sapView.CoreWebView2 == null || isSyncing) return;
            isSyncing = true;
            try
            {
                List<CoreWebView2Cookie> all = new List<CoreWebView2Cookie>();
                IList<CoreWebView2Cookie> exactList = await sapView.CoreWebView2.CookieManager.GetCookiesAsync(SapUrl);
                if (exactList != null) all.AddRange(exactList);

                IList<CoreWebView2Cookie> rootList = await sapView.CoreWebView2.CookieManager.GetCookiesAsync(SapRootUrl);
                if (rootList != null) all.AddRange(rootList);

                all.Sort(delegate(CoreWebView2Cookie a, CoreWebView2Cookie b)
                {
                    int cmp = DomainScore(b).CompareTo(DomainScore(a));
                    if (cmp != 0) return cmp;
                    bool aHost = !string.IsNullOrEmpty(a.Domain) && !a.Domain.StartsWith(".");
                    bool bHost = !string.IsNullOrEmpty(b.Domain) && !b.Domain.StartsWith(".");
                    return bHost.CompareTo(aHost);
                });

                Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.Ordinal);
                List<string> pairs = new List<string>();
                for (int i = 0; i < all.Count; i++)
                {
                    CoreWebView2Cookie c = all[i];
                    if (c == null || IsSkippedAnalyticsCookie(c.Name)) continue;
                    if (!map.ContainsKey(c.Name))
                    {
                        map[c.Name] = c.Value ?? "";
                        pairs.Add(c.Name + "=" + (c.Value ?? ""));
                    }
                }

                string cookieStr = string.Join("; ", pairs.ToArray());
                bool hasSession = cookieStr.IndexOf("SAP_SESSIONID", StringComparison.OrdinalIgnoreCase) >= 0;

                if (string.IsNullOrEmpty(cookieStr))
                {
                    wasAuthenticated = false;
                    lblStatus.Text = "\u25CF Sign in on 'SAP Sign-In' tab to connect SAP";
                    lblStatus.ForeColor = Color.FromArgb(253, 230, 138);
                    return;
                }

                if (!manualTrigger && cookieStr == lastSyncedCookie && hasSession == wasAuthenticated)
                {
                    return;
                }

                Dictionary<string, object> payload = new Dictionary<string, object>();
                payload["cookie"] = cookieStr;
                payload["hasSessionId"] = hasSession;
                payload["cookieCount"] = map.Count;
                payload["syncedAt"] = DateTime.UtcNow.ToString("o");

                string json = serializer.Serialize(payload);
                StringContent content = new StringContent(json, Encoding.UTF8, "application/json");
                HttpResponseMessage resp = await httpClient.PostAsync(SyncUrl, content);
                if (resp.IsSuccessStatusCode)
                {
                    lastSyncedCookie = cookieStr;
                    if (hasSession)
                    {
                        lblStatus.Text = "\u25CF SAP Connected & Auto-Synced (" + DateTime.Now.ToString("HH:mm:ss") + ")";
                        lblStatus.ForeColor = Color.FromArgb(134, 239, 172);

                        if (hubReady && hubView.CoreWebView2 != null)
                        {
                            string notifyJs = "if(window.SapService){window.SapService.fetchServerSyncedCookie().then(function(){if(window.SapService.prewarm)window.SapService.prewarm();document.dispatchEvent(new Event('visibilitychange'));});}";
                            try { await hubView.CoreWebView2.ExecuteScriptAsync(notifyJs); } catch { }
                        }

                        if (!wasAuthenticated)
                        {
                            wasAuthenticated = true;
                            ShowTab(true);
                        }
                    }
                    else
                    {
                        wasAuthenticated = false;
                        lblStatus.Text = "\u25CF Sign in on 'SAP Sign-In' tab to connect SAP";
                        lblStatus.ForeColor = Color.FromArgb(253, 230, 138);
                    }
                }
            }
            catch
            {
                if (manualTrigger)
                {
                    lblStatus.Text = "\u25CF Sync warning: check local server on port 8787";
                    lblStatus.ForeColor = Color.FromArgb(253, 230, 138);
                }
            }
            finally
            {
                isSyncing = false;
            }
        }
    }
}
