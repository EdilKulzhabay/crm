import { useEffect, useState } from "react";
import Container from "../../Components/Container";
import useFetchUserData from "../../customHooks/useFetchUserData";
import api from "../../api";
import MyButton from "../../Components/MyButton";
import Div from "../../Components/Div";
import MySnackBar from "../../Components/MySnackBar";
import LinkButton from "../../Components/LinkButton";
import DepartmentBottleInputs, { EMPTY_BOTTLE_COUNTS, hasBottles, toBottlePayload } from "../../Components/DepartmentBottleInputs";

export default function DepartamentGiving() {
    const userData = useFetchUserData();
    const [chFranchisee, setChFranchisee] = useState(null);
    const [counts, setCounts] = useState(EMPTY_BOTTLE_COUNTS);
    const [isSending, setIsSending] = useState(false);

    const [open, setOpen] = useState(false);
    const [message, setMessage] = useState("");
    const [status, setStatus] = useState("");

    const closeSnack = () => {
        setOpen(false);
    };

    const showSnack = (snackStatus, text) => {
        setOpen(true);
        setStatus(snackStatus);
        setMessage(text);
    };

    const getFirst = () => {
        api.get("/getFirstQueue", {
            headers: {"Content-Type": "application/json"}
        }).then(({ data }) => {
            if (data.success) {
                setChFranchisee(data.franchisee)
            }
        }).catch((e) => {
            console.log(e);
        });
    }

    useEffect(() => {
        getFirst()
    }, []);

    const give = () => {
        if (isSending) return;
        if (!hasBottles(counts)) {
            showSnack("error", "Необходимо ввести количество бутылей");
            return;
        }
        setIsSending(true);
        api.post("/departmentAction", {franchisee: chFranchisee._id, data: toBottlePayload(counts)}, {
            headers: {"Content-Type": "application/json"}
        }).then(({data}) => {
            if (data.success) {
                showSnack("success", data.overLimit ? "Отпущено сверх лимита — отмечено в истории" : "Все прошло успешно");
                setCounts(EMPTY_BOTTLE_COUNTS)
                setChFranchisee(null)
                getFirst()
            }
        }).catch((e) => {
            showSnack("error", e.response?.data?.message || "Не удалось отпустить бутыли");
        }).finally(() => setIsSending(false))
    }

    const skip = () => {
        api.get("/departmentSkip", {
            headers: {"Content-Type": "application/json"}
        }).then(({data}) => {
            if (data.success) {
                showSnack("success", "Все прошло успешно");
                getFirst()
            }
        })
    }

    return (
        <Container role={userData?.role}>
            <Div>
                Отпустить бутыли
            </Div>
            <Div />
            {chFranchisee !== null ? <>
                <Div>{chFranchisee.fullName} <MyButton click={skip}>Пропустить</MyButton> </Div>
                <Div />
                <DepartmentBottleInputs
                    counts={counts}
                    onChange={setCounts}
                    limits={{ b12kol: chFranchisee.b12kol, b19kol: chFranchisee.b19kol }}
                />
                <Div />
                <Div>
                    <MyButton click={give}>Отпустить</MyButton>
                </Div>
            </> : <>
                <Div>В очереди никого нет <LinkButton color="green" href="/departamentGivingSingle">Начать</LinkButton></Div>

            </>}
            <Div />
            <MySnackBar
                open={open}
                text={message}
                status={status}
                close={closeSnack}
            />
        </Container>
    );
}
