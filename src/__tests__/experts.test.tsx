import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { allows, expertPath, readScope, subjectIds, scopeLabel, type ExpertRequest } from "@/lib/experts";
import { ExpertBadge, TutorFields } from "@/components/experts/Tutoring";

const record: ExpertRequest = {
    id: "test",
    subject: "math",
    method: "certificate",
    active: true,
    status: "approved",
    level: 9,
    until: "2027-01-01",
    requested: null,
    feedback: null,
    callAt: null,
    callUrl: null,
};
const scope = { tutor_subject: "math", tutor_level: 9 };
describe("Tutoring", () => {
    it("uses only the verified scope, even during a new review", () => {
        expect(allows(scope, [record])).toBe(true);
        expect(allows({ ...scope, tutor_level: 8 }, [record])).toBe(true);
        expect(allows({ ...scope, tutor_level: 10 }, [record])).toBe(false);
        expect(allows({ ...scope, tutor_subject: "english" }, [record])).toBe(false);
        expect(allows(scope, [{ ...record, active: false }])).toBe(false);
        expect(allows(scope, [])).toBe(false);
        expect(allows(scope, [{ ...record, status: "reviewing", active: false }, record])).toBe(true);
    });
    it("accepts only supported subjects and school years", () => {
        const fd = new FormData();
        expect(readScope(fd)).toBeNull();
        fd.set("tutor_subject", "constructor");
        fd.set("tutor_level", "9");
        expect(readScope(fd)).toBeNull();
        for (const id of subjectIds) {
            fd.set("tutor_subject", id);
            expect(readScope(fd)?.tutor_subject).toBe(id);
        }
        for (const invalid of ["", "2.5", "14", "0", "NaN"]) {
            fd.set("tutor_level", invalid);
            expect(readScope(fd)).toBeNull();
        }
    });
    it("carries the job requirements to the profile without revealing any applicant data", () => {
        expect(expertPath(scope)).toBe("/app-home/profile/experts?subject=math&level=9");
        const html = renderToStaticMarkup(<ExpertBadge scope={scope} />);
        expect(html).toContain(scopeLabel(scope));
        expect(html).toContain("Expertenjob");
        expect(html).not.toContain("certificate");
        const fields = renderToStaticMarkup(
            <TutorFields value={{ subject: "math", level: "9" }} onChange={() => {}} />,
        );
        expect(fields).toContain('name="tutor_level"');
        expect(fields).toContain('name="tutor_subject"');
    });
});
