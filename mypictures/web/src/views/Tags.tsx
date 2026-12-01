/** Every tag of yours, with the years first. */
import { Tags as TagsIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { TagChip } from "@/components/photo-bits";
import { errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { listTags, type TagCount } from "@/lib/photos";
import { tagPath, useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

export default function Tags() {
  const { go } = useNav();
  const [tags, setTags] = useState<TagCount[] | null>(null);
  useEffect(() => { listTags().then(setTags, (e) => { notify(errorText(e), true); setTags([]); }); }, []);
  if (!tags) return <><PageHeader title={t("Tags")} /><Loading /></>;
  const years = tags.filter((x) => /^\d{4}$/.test(x.tag)).sort((a, b) => b.tag.localeCompare(a.tag));
  const own = tags.filter((x) => !/^\d{4}$/.test(x.tag)).sort((a, b) => a.tag.localeCompare(b.tag));
  return <>
    <PageHeader title={t("Tags")} description={t("Choose a tag to see its photos.")} />
    {!tags.length ? <EmptyState icon={TagsIcon} title={t("No tags yet")}>{t("Every photo gets its year as a tag. Select photos and choose Tag to add your own.")}</EmptyState>
      : <div className="flex flex-col gap-4">
        {years.length > 0 && <Section title={t("Years")}><div className="flex flex-wrap gap-1.5">{years.map((x) => <TagChip key={x.tag} tag={x.tag} count={x.count} onClick={() => go(tagPath(x.tag))} />)}</div></Section>}
        {own.length > 0 && <Section title={t("Your tags")}><div className="flex flex-wrap gap-1.5">{own.map((x) => <TagChip key={x.tag} tag={x.tag} count={x.count} onClick={() => go(tagPath(x.tag))} />)}</div></Section>}
      </div>}
  </>;
}
