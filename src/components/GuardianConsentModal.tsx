"use client";

import type { GuardianStatus } from "@/lib/types";
import type { FamilyInvitationDirection } from "@/lib/guardian/types";
import { FamilyInvitation } from "@/components/guardian/FamilyInvitation";
import { FamilyDialog } from "@/components/guardian/FamilyDialog";

interface GuardianConsentModalProps {
    isOpen: boolean;
    onClose: () => void;
    variant?: "initial" | "add";
    guardianStatus?: GuardianStatus | null;
    consentRequired?: boolean;
    direction?: FamilyInvitationDirection;
}

export function GuardianConsentModal({ isOpen, onClose, variant = "initial", guardianStatus = null, consentRequired = true, direction = "child_to_guardian" }: GuardianConsentModalProps) {
    const title = direction === "guardian_to_child" ? "Kind einladen"
        : variant === "add" ? "Weiteres Elternteil einladen" : consentRequired ? "Elternfreigabe" : "Familie verbinden";
    return <FamilyDialog open={isOpen} onClose={onClose} title={title} closeLabel="Einladung schließen">
        {isOpen && <FamilyInvitation key={direction} direction={direction} consentRequired={consentRequired} existing={guardianStatus === "pending"} />}
    </FamilyDialog>;
}
