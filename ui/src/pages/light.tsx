import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Kicker } from "@/components/plan/visuals";
import { api, ApiError } from "@/lib/api";
import { words } from "@/lib/i18n";
import { LIGHT_PAGE_WORDS, lightLine, lightTestLine, newLightKey, type LightConfigError, type LightSettingsView } from "@/lib/plania-light";

// Plania Light: connect this Plania to the owner's own Light (src/light/settings.ts). The address and a shared key;
// the key can be made here and is shown only until it is saved. Changing needs a browser on this machine and no
// settings in .env; anyone signed in sees the status and can test the connection.

export function LightPage() {
  const w = words(LIGHT_PAGE_WORDS);
  const queryClient = useQueryClient();
  const light = useQuery({ queryKey: ["light"], queryFn: api.light });
  const [url, setUrl] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const [made, setMade] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [tested, setTested] = useState<string | null>(null);

  const settled = (view: LightSettingsView) => {
    queryClient.setQueryData(["light"], view);
    void queryClient.invalidateQueries({ queryKey: ["limits"] });
  };
  const save = useMutation({
    mutationFn: (input: { url: string; secret?: string }) => api.saveLight(input),
    onSuccess: (view) => {
      settled(view);
      setUrl(null);
      setSecret("");
      setMade(false);
      setProblem(null);
      setTested(null);
      toast(view.hosted ? w.saved : w.savedNotHosted);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "LIGHT_SETTINGS_INVALID") setProblem(w.invalid[e.detail.code as LightConfigError] ?? w.saveFailed);
      else toast.error(w.saveFailed);
    },
  });
  const clear = useMutation({
    mutationFn: api.clearLight,
    onSuccess: (view) => {
      settled(view);
      setUrl(null);
      setSecret("");
      setMade(false);
      setTested(null);
      toast(w.disconnected);
    },
    onError: () => toast.error(w.saveFailed),
  });
  const test = useMutation({
    mutationFn: api.testLight,
    onSuccess: (r) => {
      setTested(lightTestLine(r));
      void queryClient.invalidateQueries({ queryKey: ["light"] });
    },
    onError: () => toast.error(w.testFailed),
  });

  const view = light.data;
  const address = url ?? view?.url ?? "";
  const canSave = !!view?.can_change && !!address.trim() && (!!secret.trim() || view.secret_set) && !save.isPending;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    save.mutate({ url: address.trim(), ...(secret.trim() ? { secret: secret.trim() } : {}) });
  }

  function makeKey() {
    setSecret(newLightKey());
    setMade(true);
    setProblem(null);
  }

  // Nothing set: the page says so itself (the shared line would point at this very page).
  const status = view?.source ? lightLine(view.status) : null;

  return (
    <div className="grid max-w-3xl gap-8">
      <header className="grid gap-2">
        <Kicker>{w.kicker}</Kicker>
        <h1 className="font-display text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">{w.title}</h1>
        <p className="text-muted-foreground">{w.lead}</p>
      </header>

      {light.isPending ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : light.isError || !view ? (
        <p className="text-sm text-destructive">{w.saveFailed}</p>
      ) : (
        <>
          <section className="grid gap-2" data-light="status">
            <h2 className="text-sm font-semibold text-muted-foreground">{w.status}</h2>
            <p>{status ?? w.none}</p>
            {view.source && (
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="outline" disabled={test.isPending} onClick={() => test.mutate()}>
                  {w.test}
                </Button>
                {tested && <span className="text-sm" role="status">{tested}</span>}
              </div>
            )}
          </section>

          {view.why_not === "ENV" && <p className="rounded-xl border bg-muted/40 p-3 text-sm">{w.envNote}</p>}
          {view.why_not === "NOT_LOOPBACK" && <p className="rounded-xl border bg-muted/40 p-3 text-sm">{w.notLoopback}</p>}

          <Card>
            <CardContent>
              <form onSubmit={submit} className="grid gap-5">
                <div className="grid gap-1.5">
                  <Label htmlFor="light-url">{w.address}</Label>
                  <Input
                    id="light-url"
                    type="url"
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    value={address}
                    disabled={!view.can_change}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      setProblem(null);
                    }}
                    placeholder="https://mi-light.vercel.app"
                  />
                  <p className="text-xs text-muted-foreground">{w.addressHint}</p>
                </div>

                {view.can_change && (
                  <div className="grid gap-1.5">
                    <Label htmlFor="light-secret">{w.secret}</Label>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        id="light-secret"
                        className="min-w-0 flex-1 font-mono text-xs"
                        autoComplete="off"
                        spellCheck={false}
                        value={secret}
                        onChange={(e) => {
                          setSecret(e.target.value);
                          setMade(false);
                          setProblem(null);
                        }}
                        placeholder={view.secret_set ? "••••••••" : ""}
                      />
                      <Button type="button" variant="outline" onClick={makeKey}>
                        {w.generate}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">{view.secret_set ? w.secretSaved : w.secretHint}</p>
                    {made && secret && (
                      <div className="grid gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                        <p>{w.copyFirst}</p>
                        <div>
                          <Button type="button" size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(secret).then(() => toast(w.copied))}>
                            <CopyIcon /> {w.copy}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {problem && (
                  <p className="text-sm text-destructive" role="alert">
                    {problem}
                  </p>
                )}

                {view.can_change && (
                  <div className="flex flex-wrap gap-3">
                    <Button type="submit" disabled={!canSave}>
                      {w.save}
                    </Button>
                    {view.source === "screen" && (
                      <Button type="button" variant="ghost" disabled={clear.isPending} onClick={() => clear.mutate()}>
                        {w.disconnect}
                      </Button>
                    )}
                  </div>
                )}
              </form>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
