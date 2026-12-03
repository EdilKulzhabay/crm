import { useEffect, useState } from "react";
import BottleHistoryItem from "../../Components/BottleHistoryItem";
import Container from "../../Components/Container";
import useFetchUserData from "../../customHooks/useFetchUserData";
import api from "../../api";
import MyButton from "../../Components/MyButton";
import Div from "../../Components/Div";
import MySnackBar from "../../Components/MySnackBar";

export default function DepartmentReceivingHistory() {
    const userData = useFetchUserData();
    const [franchisees, setFranchisees] = useState([]);
    const [chFranchisee, setChFranchisee] = useState(null);
    const [history, setHistory] = useState([])

    const [open, setOpen] = useState(false);
    const [message, setMessage] = useState("");
    const [status, setStatus] = useState("");

    const closeSnack = () => {
        setOpen(false);
    };

    useEffect(() => {
        api.get("/getAllFranchisee", {
            headers: {"Content-Type": "application/json"}
        }).then(({ data }) => {
            setFranchisees(data.franchisees);
        }).catch((e) => {
            console.log(e);
        });
    }, []);

    const getReceivHistory = async(fran) => {
        setChFranchisee(fran)
        api.post("/getReceivHistory", {id: fran?._id}, {
            headers: {"Content-Type": "application/json"}
        }).then(({ data }) => {
            setHistory(data.history)
        }).catch((e) => {
            console.log(e);
        });
    }

    const deleteDepartmentHistory = (id) => {
        api.post("/deleteDepartmentHistory", {id}, {
            headers: { "Content-Type": "application/json" },
        }).then(({data}) => {
            if (data.success) {
                getReceivHistory()
            }
        }).catch((e) => {
            console.log(e);
        })
    }

    return (
        <Container role={userData?.role}>
            <Div>
                История
            </Div>
            <Div />
            {chFranchisee === null ? <>
                <Div>
                    Список франчайзи
                </Div>
                {franchisees.map((item) => {
                    return (
                        <div key={item._id}>
                            <Div>
                                {item.fullName}
                                <MyButton click={() => {getReceivHistory(item)}}>Выбрать</MyButton>
                            </Div>
                            <Div />
                        </div>
                    );
                })}
            </> : <>
                <Div>{chFranchisee.fullName} <MyButton click={() => {setChFranchisee(null)}}>Отменить</MyButton></Div>
            </>}

            {chFranchisee !== null && <>
                {history && history.length > 0 && history.map((item) => {
                    return <BottleHistoryItem key={item?._id} item={item} onDelete={deleteDepartmentHistory} />
                })}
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
