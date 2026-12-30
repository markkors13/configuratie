"""Welke telefoon krijgt welke melding."""

import pytest

from custom_components.configuratie.meldingen import leeg, lees, neem_over, ontvangers, zet_soort, zet_telefoon

A, B = "notify.mobile_app_a", "notify.mobile_app_b"


def _aanmelding(naam, soorten, start=None):
    return {"naam": naam, "soorten": {s: {"naam": s, "uitleg": ""} for s in soorten}, "start": start or {}}


def _register():
    return {
        "laadplanner": _aanmelding("Laadplanner", ["boost", "gast"], {
            A: {"aan": True, "soorten": ["boost", "gast"]},
            B: {"aan": True, "soorten": ["gast"]},
        }),
        "warmtepomp": _aanmelding("Warmtepomp", ["klaar"], {
            A: {"aan": True, "soorten": ["klaar", "vervallen"]},
            B: {"aan": False, "soorten": ["klaar"]},
        }),
    }


def _krijgt(stand, domein, soort, bestaand=(A, B)):
    return ontvangers(stand, bestaand, domein, soort)


def test_neemt_bestaande_keuzes_over():
    stand = leeg()
    assert neem_over(stand, _register())
    assert _krijgt(stand, "laadplanner", "boost") == [A]
    assert _krijgt(stand, "laadplanner", "gast") == [A, B]
    # B had de warmtepomp uit staan: dat blijft zo, ook al staat B nu aan.
    assert _krijgt(stand, "warmtepomp", "klaar") == [A]
    assert stand["telefoons"][A]["soorten"]["warmtepomp"] == ["klaar"]


def test_volgorde_van_aanmelden_maakt_niet_uit():
    register = _register()
    los, samen = leeg(), leeg()
    neem_over(samen, register)
    for domein in ("warmtepomp", "laadplanner"):
        neem_over(los, {domein: register[domein]})
    for domein, soort in (("laadplanner", "boost"), ("laadplanner", "gast"), ("warmtepomp", "klaar")):
        assert _krijgt(los, domein, soort) == _krijgt(samen, domein, soort)


def test_tweede_keer_verandert_niets_meer():
    stand = leeg()
    neem_over(stand, _register())
    zet_soort(stand, _register(), A, "laadplanner", "boost", False)
    assert not neem_over(stand, _register())
    assert _krijgt(stand, "laadplanner", "boost") == []


def test_nieuwe_soort_voor_wie_al_iets_van_die_integratie_krijgt():
    stand, register = leeg(), _register()
    neem_over(stand, register)
    register["warmtepomp"] = _aanmelding("Warmtepomp", ["klaar", "mislukt"])
    assert neem_over(stand, register)
    assert _krijgt(stand, "warmtepomp", "mislukt") == [A]
    assert not neem_over(stand, register)


def test_afgemelde_integratie_houdt_haar_keuzes():
    stand, register = leeg(), _register()
    neem_over(stand, register)
    zonder = {"laadplanner": register["laadplanner"]}
    assert not neem_over(stand, zonder)
    neem_over(stand, register)
    assert _krijgt(stand, "warmtepomp", "klaar") == [A]


def test_nieuwe_telefoon_krijgt_niets_tot_hij_aan_staat():
    stand, register = leeg(), _register()
    neem_over(stand, register)
    c = "notify.mobile_app_c"
    assert c not in _krijgt(stand, "laadplanner", "gast", [A, B, c])
    with pytest.raises(ValueError):
        zet_soort(stand, register, c, "laadplanner", "gast", True)
    zet_telefoon(stand, register, c, True)
    assert c in _krijgt(stand, "laadplanner", "gast", [A, B, c])
    assert c in _krijgt(stand, "warmtepomp", "klaar", [A, B, c])


def test_uit_en_weer_aan_houdt_de_vinkjes():
    stand, register = leeg(), _register()
    neem_over(stand, register)
    zet_telefoon(stand, register, B, False)
    assert _krijgt(stand, "laadplanner", "gast") == [A]
    zet_telefoon(stand, register, B, True)
    assert _krijgt(stand, "laadplanner", "gast") == [A, B]
    assert _krijgt(stand, "warmtepomp", "klaar") == [A]


def test_verdwenen_telefoon_wordt_overgeslagen():
    stand = leeg()
    neem_over(stand, _register())
    assert _krijgt(stand, "laadplanner", "gast", [B]) == [B]


def test_onbekende_soort_geweigerd():
    stand, register = leeg(), _register()
    neem_over(stand, register)
    for domein, soort in (("laadplanner", "onzin"), ("onzin", "boost")):
        with pytest.raises(ValueError):
            zet_soort(stand, register, A, domein, soort, True)


@pytest.mark.parametrize("ruw", [None, [], "x", {"telefoons": []}, {"telefoons": {A: 1}, "gekend": 3}])
def test_onleesbare_opslag(ruw):
    assert lees(ruw) == leeg()


def test_opslag_heen_en_terug():
    stand = leeg()
    neem_over(stand, _register())
    assert lees(stand) == stand
